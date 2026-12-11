from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parseaddr

from app.core.config import settings
from app.core.uow import UnitOfWork
from app.infrastructure.email.imap_inbox_service import IMAPInboxService, InboxEmail
from app.infrastructure.email.factory import build_imap_inbox_service
from app.infrastructure.email.reply_token_codec import ReplyTokenCodec
from shared.process_notifications import build_process_notification_event
from app.services.files import FileService
from app.domain.exceptions import Conflict, Forbidden
from app.domain.policies import RequestPolicy

logger = logging.getLogger("gunicorn.error")


@dataclass(slots=True, frozen=True)
class ReplyProcessingResult:
    processed_emails: int
    created_offers: int
    saved_files: int
    skipped_emails: int


class ProcessRequestReplyUseCase:
    def __init__(
        self,
        *,
        uow_factory: type[UnitOfWork] = UnitOfWork,
        inbox_service: IMAPInboxService | None,
        reply_token_codec: ReplyTokenCodec | None,
    ) -> None:
        self._uow_factory = uow_factory
        self._inbox_service = inbox_service
        self._reply_token_codec = reply_token_codec

    @classmethod
    def from_settings(cls) -> "ProcessRequestReplyUseCase":
        if not settings.reply_email_token_secret:
            raise ValueError("Reply token secret is not configured")

        inbox_service = build_imap_inbox_service()
        token_codec = ReplyTokenCodec(secret=settings.reply_email_token_secret)
        return cls(
            inbox_service=inbox_service,
            reply_token_codec=token_codec,
        )

    async def execute(self) -> ReplyProcessingResult:
        if self._inbox_service is None:
            raise RuntimeError("IMAP adapter is required for legacy polling")
        emails = await self._inbox_service.read_unseen()
        logger.info("Reply processing poll started: fetched_emails=%s", len(emails))

        created_offers = 0
        saved_files = 0
        skipped_emails = 0

        for incoming in emails:
            logger.info(
                "Processing inbound email: uid=%s message_id=%s from=%s subject=%s text_len=%s attachments=%s",
                incoming.uid,
                incoming.message_id,
                incoming.from_email,
                incoming.subject,
                len(incoming.text or ""),
                len(incoming.attachments),
            )
            try:
                processed, offer_created, attached_files = await self._process_single_email(incoming)
            except Exception:
                skipped_emails += 1
                logger.exception(
                    "Inbound email processing failed with exception: uid=%s message_id=%s from=%s",
                    incoming.uid,
                    incoming.message_id,
                    incoming.from_email,
                )
                continue

            if not processed:
                skipped_emails += 1
                continue
            if offer_created:
                created_offers += 1
            saved_files += attached_files

        result = ReplyProcessingResult(
            processed_emails=len(emails) - skipped_emails,
            created_offers=created_offers,
            saved_files=saved_files,
            skipped_emails=skipped_emails,
        )
        logger.info(
            "Reply processing poll finished: processed=%s skipped=%s offers=%s files=%s",
            result.processed_emails,
            result.skipped_emails,
            result.created_offers,
            result.saved_files,
        )
        return result

    async def route_registered_email(self, *, uow: UnitOfWork, incoming, message) -> bool:
        """Caller holds the registered email lock and owns this transaction.

        Resolve the request from the signed code, independently of its historic
        recipient claim. Sender addresses determine the business contractor.
        """
        if incoming.routing_status != "unassigned" or incoming.offer_id is not None:
            return False
        incoming.updated_at = datetime.now(timezone.utc)
        if str(message.get("Auto-Submitted", "")).strip().lower() == "auto-replied" or message.get_content_type() == "multipart/report":
            incoming.routing_reason = "automatic_reply_or_delivery_report"
            return False
        if self._reply_token_codec is None:
            incoming.routing_reason = "reply_code_not_configured"
            return False
        ids = await self._reply_token_codec.extract_request_ids(message)
        if len(ids) != 1:
            incoming.routing_reason = "ambiguous_request_codes" if ids else "request_code_missing_or_invalid"
            return False
        request_id = next(iter(ids))
        return await self.assign_registered_email(uow=uow, incoming=incoming, request_id=request_id)

    async def assign_registered_email(self, *, uow: UnitOfWork, incoming, request_id: str,
                                      actor_user_id: str | None = None) -> bool:
        """Reuse the same request/contractor/lifecycle rules for manual classification.

        The caller authorizes manual actions, locks the email and owns the UoW.
        """
        request = await uow.requests.get_by_id(request_id=request_id)
        if request is None:
            incoming.routing_reason = "request_not_found"
            return False
        incoming.request_id = request_id
        candidates = await uow.profiles.find_contractors_by_sender_email(
            email=incoming.sender_email, contractor_role_id=settings.contractor_role_id)
        sender_offer = await uow.offers.get_sender_offer(request_id=request_id, sender_email=incoming.sender_email)
        contractor_id = sender_offer.id_user if sender_offer else (candidates[0][0] if len(candidates) == 1 else None)
        if contractor_id is not None:
            # Same lock ordering as profile status changes and offer acceptance.
            await uow.users.lock_status_change(user_id=contractor_id)
        await uow.requests.lock_offer_lifecycle(request_id=request_id)
        request = await uow.requests.get_by_id(request_id=request_id)
        if request is None or request.status not in {"open", "review"}:
            incoming.routing_reason = "request_not_editable"
            return False
        owner = await uow.users.get_by_id(request.id_user)
        if owner is None or not RequestPolicy.is_contractor_request_lifecycle_eligible(request_owner_role_id=owner.id_role):
            incoming.routing_reason = "request_not_published"
            return False
        # Manual assignment/merge may have completed while this transaction
        # waited for the request lock. Retry with the new contractor's user
        # lock first; never reverse the established user -> request ordering.
        sender_offer = await uow.offers.get_sender_offer(request_id=request_id, sender_email=incoming.sender_email)
        resolved_contractor_id = sender_offer.id_user if sender_offer else (candidates[0][0] if len(candidates) == 1 else None)
        if resolved_contractor_id != contractor_id:
            raise Conflict("Привязка отправителя изменилась во время обработки. Повторите распределение")
        if contractor_id is not None:
            from app.services.offer_factory import build_offer_service
            try:
                await build_offer_service(uow).ensure_contractor_eligible_for_request(
                    contractor_user_id=contractor_id, request=request)
            except (Conflict, Forbidden):
                incoming.routing_reason = "contractor_not_eligible"
                return False
            await uow.offers.lock_contractor_offer_creation(request_id=request_id, contractor_user_id=contractor_id)
            offer = await uow.offers.get_current_contractor_offer(request_id=request_id, contractor_user_id=contractor_id)
        else:
            offer = sender_offer
        is_new = offer is None
        if is_new:
            offer = await uow.offers.create(request_id=request_id, contractor_user_id=contractor_id)
        changed_files = await uow.inbound_offer_emails.attach_files_to_offer(email_id=incoming.id, offer_id=offer.id)
        incoming.offer_id, incoming.routing_status = offer.id, "assigned"
        incoming.assignment_method = "manual" if actor_user_id is not None else "reply_code"
        incoming.assigned_by = actor_user_id
        incoming.assigned_at = datetime.now(timezone.utc)
        incoming.routing_reason = None if contractor_id else ("contractor_ambiguous" if candidates else "contractor_not_found")
        offer.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
        uow.record_process_event(build_process_notification_event(
            event_type="offer.created" if is_new else "offer.updated", actor_user_id=None,
            entity_type="offer", entity_id=offer.id, request_id=request_id, offer_id=offer.id,
            dedupe_key=f"inbound-email:{incoming.id}:assigned",
            payload={"recipient_user_id": request.id_user, "offer_author_user_id": contractor_id,
                     "changed_file_count": changed_files},
        ))
        return True

    async def _process_single_email(self, incoming: InboxEmail) -> tuple[bool, bool, int]:
        if not incoming.message_id:
            logger.info("Skip email: empty Message-ID uid=%s from=%s", incoming.uid, incoming.from_email)
            return False, False, 0

        from_email = parseaddr(incoming.from_email)[1].strip().lower()
        if not from_email:
            logger.info(
                "Skip email: cannot parse sender address uid=%s raw_from=%s message_id=%s",
                incoming.uid,
                incoming.from_email,
                incoming.message_id,
            )
            return False, False, 0

        reply_token = await self._reply_token_codec.extract_token_from_email(incoming.message)
        if not reply_token:
            logger.info(
                "Skip email: reply token not found uid=%s message_id=%s subject=%s",
                incoming.uid,
                incoming.message_id,
                incoming.subject,
            )
            return False, False, 0

        claims = await self._reply_token_codec.parse_token(reply_token)
        logger.info(
            "Reply token decoded: uid=%s message_id=%s request_id=%s user_id=%s",
            incoming.uid,
            incoming.message_id,
            claims.request_id,
            claims.user_id,
        )

        async with self._uow_factory() as uow:
            assert uow.profiles is not None
            assert uow.inbound_offer_emails is not None
            assert uow.offers is not None
            assert uow.requests is not None
            assert uow.files is not None
            file_service = FileService(uow.files)
            try:
                await uow.inbound_offer_emails.lock(incoming.message_id)
                duplicate = await uow.inbound_offer_emails.exists(incoming.message_id)
                if duplicate:
                    logger.info(
                        "Skip email: duplicate Message-ID already exists uid=%s message_id=%s",
                        incoming.uid,
                        incoming.message_id,
                    )
                    return False, False, 0

                contractor_profile = await uow.profiles.get_active_contractor_by_mail(
                    email=from_email,
                    contractor_role_id=settings.contractor_role_id,
                )
                if contractor_profile is None:
                    logger.info(
                        "Skip email: contractor profile not found or inactive uid=%s message_id=%s sender=%s",
                        incoming.uid,
                        incoming.message_id,
                        from_email,
                    )
                    return False, False, 0

                if contractor_profile.id != claims.user_id:
                    logger.info(
                        "Skip email: token user mismatch uid=%s message_id=%s sender_user_id=%s token_user_id=%s",
                        incoming.uid,
                        incoming.message_id,
                        contractor_profile.id,
                        claims.user_id,
                    )
                    return False, False, 0

                request = await uow.requests.get_by_id(request_id=claims.request_id)
                if request is None:
                    logger.info(
                        "Skip email: request not found uid=%s message_id=%s request_id=%s",
                        incoming.uid,
                        incoming.message_id,
                        claims.request_id,
                    )
                    return False, False, 0

                if await uow.requests.is_hidden_for_contractor(
                    request_id=claims.request_id,
                    contractor_user_id=contractor_profile.id,
                ):
                    logger.info(
                        "Skip email: request is hidden for contractor uid=%s message_id=%s request_id=%s contractor_id=%s",
                        incoming.uid,
                        incoming.message_id,
                        claims.request_id,
                        contractor_profile.id,
                    )
                    return False, False, 0

                await uow.requests.lock_offer_lifecycle(request_id=claims.request_id)
                request = await uow.requests.get_by_id(request_id=claims.request_id)
                if request is None or request.status not in {"open", "review"}:
                    return False, False, 0
                await uow.offers.lock_contractor_offer_creation(
                    request_id=claims.request_id, contractor_user_id=contractor_profile.id,
                )
                offer = await uow.offers.get_contractor_offer_for_request(
                    request_id=claims.request_id,
                    contractor_user_id=contractor_profile.id,
                )

                is_new_offer = offer is None or offer.status == "deleted"
                if is_new_offer:
                    offer = await uow.offers.create(
                        request_id=claims.request_id,
                        contractor_user_id=contractor_profile.id,
                    )
                    logger.info(
                        "Created new offer from email: uid=%s message_id=%s offer_id=%s request_id=%s contractor_id=%s",
                        incoming.uid,
                        incoming.message_id,
                        offer.id,
                        claims.request_id,
                        contractor_profile.id,
                    )
                else:
                    logger.info(
                        "Using existing offer for email: uid=%s message_id=%s offer_id=%s",
                        incoming.uid,
                        incoming.message_id,
                        offer.id,
                    )

                assert offer is not None
                files_saved = 0
                for attachment in incoming.attachments:
                    prepared = await file_service.prepare_bytes(
                        original_name=attachment.original_name,
                        content_bytes=attachment.content_bytes,
                        mime_type=attachment.content_type,
                    )
                    db_file = await file_service.create_offer_file(offer_id=offer.id, upload=prepared)
                    await uow.offers.attach_file(offer_id=offer.id, file_id=db_file.id)
                    files_saved += 1
                await uow.inbound_offer_emails.record(
                    message_id=incoming.message_id, offer_id=offer.id,
                    sender_email=from_email, body=incoming.text,
                )
                uow.record_process_event(build_process_notification_event(
                    event_type="offer.created" if is_new_offer else "offer.updated",
                    actor_user_id=None, entity_type="offer", entity_id=offer.id,
                    request_id=request.id, offer_id=offer.id,
                    dedupe_key=f"inbound-offer-email:{incoming.message_id}",
                    payload={"recipient_user_id": request.id_user,
                             "offer_author_user_id": contractor_profile.id,
                             "changed_file_count": files_saved},
                ))
                return True, is_new_offer, files_saved
            except Exception:
                await file_service.cleanup_tracked_objects()
                raise
