import hashlib
from datetime import datetime, timezone

from sqlalchemy import select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from app.domain.inbound_mail import InboundMailDelivery
from app.models.orm_models import (
    InboundOfferEmail, InboundEmailContent, InboundEmailFile,
    InboundEmailReviewRecipient, Offer,
)


class InboundOfferEmailRepository:
    """Idempotency and source evidence for automatic email imports."""

    def __init__(self, session: AsyncSession):
        self._session = session

    async def lock(self, message_id: str) -> None:
        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
            {"key": f"inbound-offer-email:{message_id}"},
        )

    async def exists(self, message_id: str) -> bool:
        return await self._session.scalar(
            select(InboundOfferEmail.message_id).where(InboundOfferEmail.message_id == message_id)
        ) is not None

    async def record(self, *, message_id: str, offer_id: int, sender_email: str, body: str) -> None:
        """Compatibility entrypoint for the existing importer during rollout."""
        request_id = await self._session.scalar(select(Offer.id_request).where(Offer.id == offer_id))
        if request_id is None:
            raise ValueError("КП для входящего письма не найдено")
        item = InboundOfferEmail(
            message_id=message_id, offer_id=offer_id, sender_email=sender_email, body=body,
            request_id=request_id, routing_status="assigned", processing_status="processed",
            assignment_method="legacy", assigned_at=datetime.now(timezone.utc),
        )
        self._session.add(item)
        await self._session.flush()
        self._session.add(InboundEmailContent(email_id=item.id, body_text=body))

    async def register_delivery(
        self, delivery: InboundMailDelivery, *, reviewers: dict[str, dict],
    ) -> tuple[int, bool]:
        """Persist delivery, content and a fixed electorate in the caller's transaction.

        A retry returns the original receipt without modifying content or adding
        newly appointed administrators to the existing electorate.
        """
        values = dict(
            mailbox_key=delivery.mailbox_key, folder=delivery.folder,
            uidvalidity=delivery.uidvalidity, imap_uid=delivery.imap_uid,
            message_id=delivery.message_id or None, sender_email=delivery.sender_email,
            subject=delivery.subject, body=delivery.reply_text,
            content_sha256=hashlib.sha256(delivery.raw_mime).hexdigest(),
        )
        if delivery.received_at is not None:
            # Existing received_at is TIMESTAMP without timezone. Keep UTC values
            # at that compatibility boundary; all new technical dates are aware.
            received_at = delivery.received_at
            if received_at.tzinfo is not None:
                received_at = received_at.astimezone(timezone.utc).replace(tzinfo=None)
            values["received_at"] = received_at
        email_id = await self._session.scalar(
            insert(InboundOfferEmail).values(**values)
            .on_conflict_do_nothing(constraint="inbound_email_delivery_unique")
            .returning(InboundOfferEmail.id)
        )
        if email_id is None:
            existing = await self._session.scalar(select(InboundOfferEmail).where(
                InboundOfferEmail.mailbox_key == delivery.mailbox_key,
                InboundOfferEmail.folder == delivery.folder,
                InboundOfferEmail.uidvalidity == delivery.uidvalidity,
                InboundOfferEmail.imap_uid == delivery.imap_uid,
            ))
            if existing.content_sha256 != values["content_sha256"]:
                raise ValueError("Содержимое зарегистрированной IMAP-доставки изменилось")
            return existing.id, False
        self._session.add(InboundEmailContent(
            email_id=email_id, raw_mime=delivery.raw_mime, headers=delivery.headers,
            body_text=delivery.body_text, body_html=delivery.body_html,
        ))
        for user_id, snapshot in reviewers.items():
            self._session.add(InboundEmailReviewRecipient(
                email_id=email_id, reviewer_user_id=user_id, reviewer_scope_snapshot=snapshot,
            ))
        await self._session.flush()
        return email_id, True

    async def get(self, email_id: int, *, for_update: bool = False) -> InboundOfferEmail | None:
        stmt = select(InboundOfferEmail).where(InboundOfferEmail.id == email_id)
        if for_update:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        return await self._session.scalar(stmt)

    async def get_content(self, email_id: int) -> InboundEmailContent | None:
        return await self._session.get(InboundEmailContent, email_id)

    async def find_delivery(self, *, mailbox_key: str, folder: str, uidvalidity: int, imap_uid: int) -> InboundOfferEmail | None:
        return await self._session.scalar(select(InboundOfferEmail).where(
            InboundOfferEmail.mailbox_key == mailbox_key, InboundOfferEmail.folder == folder,
            InboundOfferEmail.uidvalidity == uidvalidity, InboundOfferEmail.imap_uid == imap_uid,
        ))

    async def next_pending_locked(self, *, mailbox_key: str, folder: str) -> InboundOfferEmail | None:
        return await self._session.scalar(select(InboundOfferEmail).where(
            InboundOfferEmail.mailbox_key == mailbox_key, InboundOfferEmail.folder == folder,
            InboundOfferEmail.processing_status.in_(["pending", "retry"]),
            (InboundOfferEmail.next_attempt_at.is_(None) | (InboundOfferEmail.next_attempt_at <= datetime.now(timezone.utc))),
        ).order_by(InboundOfferEmail.id).limit(1).with_for_update(skip_locked=True))

    async def list_reviewers(self, email_id: int) -> list[InboundEmailReviewRecipient]:
        rows = await self._session.scalars(select(InboundEmailReviewRecipient).where(
            InboundEmailReviewRecipient.email_id == email_id,
        ).order_by(InboundEmailReviewRecipient.reviewer_user_id))
        return list(rows)

    async def set_review_decision(self, *, email_id: int, reviewer_user_id: str, decision: str) -> bool:
        """Caller owns authorisation and holds the email row lock."""
        result = await self._session.execute(update(InboundEmailReviewRecipient).where(
            InboundEmailReviewRecipient.email_id == email_id,
            InboundEmailReviewRecipient.reviewer_user_id == reviewer_user_id,
        ).values(decision=decision, decided_at=datetime.now(timezone.utc) if decision == "spam" else None))
        return bool(result.rowcount)

    async def link_file(self, *, email_id: int, file_id: int) -> None:
        await self._session.execute(insert(InboundEmailFile).values(
            email_id=email_id, file_id=file_id,
        ).on_conflict_do_nothing())

    async def list_file_ids(self, email_id: int) -> list[int]:
        return list(await self._session.scalars(select(InboundEmailFile.file_id).where(
            InboundEmailFile.email_id == email_id,
        ).order_by(InboundEmailFile.file_id)))

    async def next_unrouted_locked(self, *, mailbox_key: str, folder: str) -> InboundOfferEmail | None:
        return await self._session.scalar(select(InboundOfferEmail).where(
            InboundOfferEmail.mailbox_key == mailbox_key, InboundOfferEmail.folder == folder,
            InboundOfferEmail.processing_status == "processed", InboundOfferEmail.routing_status == "unassigned",
            InboundOfferEmail.routing_reason.is_(None), InboundOfferEmail.attempts < 10,
            (InboundOfferEmail.next_attempt_at.is_(None) | (InboundOfferEmail.next_attempt_at <= datetime.now(timezone.utc))),
        ).order_by(InboundOfferEmail.id).limit(1).with_for_update(skip_locked=True))

    async def attach_files_to_offer(self, *, email_id: int, offer_id: int) -> int:
        from app.models.orm_models import OfferFile
        ids = await self.list_file_ids(email_id)
        for file_id in ids:
            await self._session.execute(insert(OfferFile).values(id=file_id, id_offer=offer_id).on_conflict_do_nothing())
        return len(ids)

    async def move_offer_links(self, *, source_offer_id: int, target_offer_id: int) -> None:
        await self._session.execute(update(InboundOfferEmail).where(InboundOfferEmail.offer_id == source_offer_id)
            .values(offer_id=target_offer_id, updated_at=datetime.now(timezone.utc)))

    async def clear_contractor_resolution_reason(self, *, offer_id: int) -> None:
        await self._session.execute(update(InboundOfferEmail).where(
            InboundOfferEmail.offer_id == offer_id,
            InboundOfferEmail.routing_reason.in_(["contractor_not_found", "contractor_ambiguous"]),
        ).values(routing_reason=None, updated_at=datetime.now(timezone.utc)))

    async def has_file_link(self, file_id: int) -> bool:
        return await self._session.scalar(select(InboundEmailFile.file_id).where(InboundEmailFile.file_id == file_id).limit(1)) is not None

    async def list_file_request_owner_ids(self, file_id: int) -> list[str]:
        from app.models.orm_models import Request
        return list(await self._session.scalars(select(Request.id_user).join(Offer, Offer.id_request == Request.id)
            .join(InboundOfferEmail, InboundOfferEmail.offer_id == Offer.id)
            .join(InboundEmailFile, InboundEmailFile.email_id == InboundOfferEmail.id)
            .where(InboundEmailFile.file_id == file_id, InboundOfferEmail.routing_status == "assigned").distinct()))

    async def list_for_offer(self, offer_id: int, *, after_id: int = 0, limit: int = 51) -> list[InboundOfferEmail]:
        return list(await self._session.scalars(select(InboundOfferEmail).where(InboundOfferEmail.offer_id == offer_id)
            .where(InboundOfferEmail.id > after_id)
            .options(load_only(InboundOfferEmail.id, InboundOfferEmail.subject, InboundOfferEmail.sender_email, InboundOfferEmail.received_at))
            .order_by(InboundOfferEmail.id).limit(limit)))

    async def list_holding(self, *, reviewer_user_id: str, superadmin: bool,
                           view: str, before_id: int = 0, limit: int = 51) -> list[InboundOfferEmail]:
        from sqlalchemy import or_
        personal = select(InboundEmailReviewRecipient.email_id).where(
            InboundEmailReviewRecipient.reviewer_user_id == reviewer_user_id,
        )
        stmt = select(InboundOfferEmail).where(InboundOfferEmail.offer_id.is_(None),
            InboundOfferEmail.routing_status.in_(["unassigned", "spam"]))
        if view == "pending":
            stmt = stmt.where(InboundOfferEmail.routing_status == "unassigned")
            if not superadmin:
                stmt = stmt.where(InboundOfferEmail.id.in_(personal.where(InboundEmailReviewRecipient.decision == "pending")))
        elif view == "spam":
            stmt = stmt.where(or_(InboundOfferEmail.routing_status == "spam",
                InboundOfferEmail.id.in_(personal.where(InboundEmailReviewRecipient.decision == "spam"))))
        if before_id:
            stmt = stmt.where(InboundOfferEmail.id < before_id)
        return list(await self._session.scalars(stmt.options(load_only(
            InboundOfferEmail.id, InboundOfferEmail.subject, InboundOfferEmail.sender_email,
            InboundOfferEmail.received_at, InboundOfferEmail.routing_status,
            InboundOfferEmail.processing_status, InboundOfferEmail.routing_reason,
        )).order_by(InboundOfferEmail.id.desc()).limit(limit)))

    async def list_reviewers_for_emails(self, email_ids: list[int]) -> list[InboundEmailReviewRecipient]:
        return list(await self._session.scalars(select(InboundEmailReviewRecipient)
            .where(InboundEmailReviewRecipient.email_id.in_(email_ids)))) if email_ids else []

    async def has_unassigned_file(self, file_id: int) -> bool:
        return await self._session.scalar(select(InboundEmailFile.file_id).join(
            InboundOfferEmail, InboundOfferEmail.id == InboundEmailFile.email_id,
        ).where(InboundEmailFile.file_id == file_id, InboundOfferEmail.offer_id.is_(None),
            InboundOfferEmail.routing_status.in_(["unassigned", "spam"])).limit(1)) is not None
