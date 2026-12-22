"""Durable ingress and MIME preparation. Business routing is a separate step."""
from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.core.uow import UnitOfWork
from app.domain.exceptions import Conflict, NotFound
from app.domain.inbound_mail import InboundMailDelivery
from app.infrastructure.email.inbound_mime import message_bodies, message_metadata, parse_mime
from app.infrastructure.iam_client import IamClient
from app.services.files import FileService
from app.services.process_request_reply_use_case import ProcessRequestReplyUseCase
from app.infrastructure.email.reply_token_codec import ReplyTokenCodec


class InboundMailReceptionService:
    def __init__(self, *, uow_factory=UnitOfWork, iam_client=None, file_service_factory=FileService):
        self.uows = uow_factory
        self.iam = iam_client or IamClient()
        self.files = file_service_factory

    def validate_identity(self, mailbox_key, folder):
        if mailbox_key != settings.mailbox_key or folder != settings.imap_mailbox:
            raise Conflict("Ящик или папка не разрешены для приёма")

    async def lease(self, *, mailbox_key, folder, uidvalidity, owner):
        self.validate_identity(mailbox_key, folder)
        async with self.uows() as uow:
            cursor = await uow.mailbox_sync.get_or_create_locked(mailbox_key=mailbox_key, folder=folder, uidvalidity=uidvalidity)
            now = datetime.now(timezone.utc)
            if cursor.uidvalidity != uidvalidity:
                raise Conflict("UIDVALIDITY изменился: требуется сверка почтовой папки")
            if cursor.lease_owner != owner and cursor.lease_until and cursor.lease_until > now:
                raise Conflict("Почтовую папку уже обрабатывает другой receiver")
            cursor.lease_owner, cursor.lease_until = owner, now + timedelta(minutes=15)
            return {"last_registered_uid": cursor.last_registered_uid}

    async def reviewers(self, uow):
        grouped = {}
        for user_id, subject_id, unit_id in await uow.units.list_active_bound_members():
            entry = grouped.setdefault(user_id, {"subject_id": subject_id, "unit_ids": []})
            entry["unit_ids"].append(unit_id)
        result = {}
        for user_id, snapshot in grouped.items():
            try:
                account = await self.iam.get_credential_state(account_id=snapshot["subject_id"])
            except NotFound:
                continue
            if account.role == "admin" and account.auth_status == "active" and account.role_active is not False:
                result[user_id] = {"unit_ids": snapshot["unit_ids"]}
        return result

    async def complete(self, *, mailbox_key, folder, uidvalidity, owner):
        self.validate_identity(mailbox_key, folder)
        async with self.uows() as uow:
            cursor = await uow.mailbox_sync.get_or_create_locked(mailbox_key=mailbox_key, folder=folder, uidvalidity=uidvalidity)
            now = datetime.now(timezone.utc)
            if cursor.uidvalidity != uidvalidity or cursor.lease_owner != owner or not cursor.lease_until or cursor.lease_until <= now:
                raise Conflict("Резервирование почтовой папки истекло или изменилось")
            cursor.last_success_at = now
            cursor.lease_owner = cursor.lease_until = None
        return {"completed": True}

    async def receive(self, *, mailbox_key, folder, uidvalidity, imap_uid, owner, raw):
        self.validate_identity(mailbox_key, folder)
        if not raw or len(raw) > settings.mail_max_message_bytes:
            raise Conflict("Недопустимый размер письма")
        # Keep even malformed MIME: failed metadata extraction must not lose the source.
        try:
            metadata = message_metadata(parse_mime(raw))
        except Exception:
            metadata = dict(sender_email="", subject="", headers={})
        delivery = InboundMailDelivery(mailbox_key=mailbox_key, folder=folder,
            uidvalidity=uidvalidity, imap_uid=imap_uid, raw_mime=raw, **metadata)
        async with self.uows() as uow:
            cursor = await uow.mailbox_sync.get_or_create_locked(mailbox_key=mailbox_key, folder=folder, uidvalidity=uidvalidity)
            now = datetime.now(timezone.utc)
            if cursor.uidvalidity != uidvalidity or cursor.lease_owner != owner or not cursor.lease_until or cursor.lease_until <= now:
                raise Conflict("Резервирование почтовой папки истекло или изменилось")
            existing = await uow.inbound_offer_emails.find_delivery(mailbox_key=mailbox_key, folder=folder,
                uidvalidity=uidvalidity, imap_uid=imap_uid)
            if existing is None and imap_uid <= cursor.last_registered_uid:
                raise Conflict("Позиция доставки требует сверки")
            reviewers = {} if existing is not None else await self.reviewers(uow)
            email_id, created = await uow.inbound_offer_emails.register_delivery(delivery, reviewers=reviewers)
            cursor.last_registered_uid = max(cursor.last_registered_uid, imap_uid)
            cursor.last_success_at = now
            cursor.lease_until = now + timedelta(minutes=15)
            return {"email_id": email_id, "created": created}

    async def prepare_pending(self, *, limit=10):
        completed = 0
        for _ in range(limit):
            email_id = None
            files = None
            try:
                async with self.uows() as uow:
                    item = await uow.inbound_offer_emails.next_pending_locked(mailbox_key=settings.mailbox_key, folder=settings.imap_mailbox)
                    if item is None:
                        break
                    email_id = item.id
                    content = await uow.inbound_offer_emails.get_content(email_id)
                    message = parse_mime(content.raw_mime)
                    plain, html, readable = message_bodies(message)
                    content.body_text, content.body_html, item.body = plain, html, readable
                    files = self.files(uow.files)
                    for part in message.walk():
                        if part.get_content_disposition() != "attachment":
                            continue
                        prepared = files.prepare_prechecked_mail_bytes(original_name=part.get_filename() or "attachment.bin",
                            content_bytes=part.get_payload(decode=True) or b"", mime_type=part.get_content_type())
                        stored = await files.create_inbound_email_file(upload=prepared)
                        await uow.inbound_offer_emails.link_file(email_id=email_id, file_id=stored.id)
                    item.processing_status = "processed"
                    item.processed_at = item.updated_at = datetime.now(timezone.utc)
                    item.next_attempt_at = item.last_error_code = None
                completed += 1
            except Exception as exc:
                if files is not None:
                    await files.cleanup_tracked_objects()
                if email_id is None:
                    raise
                async with self.uows() as uow:
                    item = await uow.inbound_offer_emails.get(email_id, for_update=True)
                    # Another worker may have succeeded since the failed attempt rolled back.
                    if item.processing_status != "processed":
                        item.attempts += 1
                        item.processing_status = "failed" if item.attempts >= 10 else "retry"
                        item.last_error_code = type(exc).__name__
                        item.updated_at = datetime.now(timezone.utc)
                        item.next_attempt_at = item.updated_at + timedelta(seconds=min(3600, 30 * 2 ** item.attempts))
        return {"prepared": completed, "routed": await self.route_ready(limit=limit)}

    async def route_ready(self, *, limit=10):
        codec = ReplyTokenCodec(secret=settings.reply_email_token_secret) if settings.reply_email_token_secret else None
        use_case = ProcessRequestReplyUseCase(inbox_service=None, reply_token_codec=codec)
        routed = 0
        for _ in range(limit):
            email_id = None
            try:
                async with self.uows() as uow:
                    incoming = await uow.inbound_offer_emails.next_unrouted_locked(
                        mailbox_key=settings.mailbox_key, folder=settings.imap_mailbox)
                    if incoming is None:
                        break
                    email_id = incoming.id
                    content = await uow.inbound_offer_emails.get_content(email_id)
                    assigned = await use_case.route_registered_email(uow=uow, incoming=incoming,
                                                                    message=parse_mime(content.raw_mime))
                    incoming.next_attempt_at = incoming.last_error_code = None
                routed += int(assigned)
            except Exception as exc:
                if email_id is None:
                    raise
                async with self.uows() as uow:
                    incoming = await uow.inbound_offer_emails.get(email_id, for_update=True)
                    if incoming.offer_id is None and incoming.routing_reason is None:
                        incoming.attempts += 1
                        incoming.last_error_code = type(exc).__name__
                        incoming.next_attempt_at = datetime.now(timezone.utc) + timedelta(seconds=min(3600, 30 * 2 ** incoming.attempts))
                        if incoming.attempts >= 10:
                            incoming.processing_status = "failed"
        return routed
