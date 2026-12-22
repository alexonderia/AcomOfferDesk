from email.message import EmailMessage
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import select, text

from app.core.config import settings
from app.core.uow import UnitOfWork
from app.domain.exceptions import AuthenticationUnavailable, Conflict
from app.models.orm_models import File, InboundOfferEmail, Unit, UnitMember, User
from app.models.auth_models import UserAuthAccount
from app.services.files import FileService
from app.services.inbound_mail_reception import InboundMailReceptionService


@pytest.fixture
def reception(pg_sessions, monkeypatch):
    key = uuid4().hex
    monkeypatch.setattr(settings, "mailbox_key", key)
    monkeypatch.setattr(settings, "imap_mailbox", "INBOX")
    monkeypatch.setattr(settings, "email_enabled", False)
    monkeypatch.setattr(settings, "mail_attachments_prechecked", True)
    states = {}
    async def credential_state(*, account_id):
        return states.get(account_id, SimpleNamespace(role="economist", auth_status="active", role_active=True))
    iam = SimpleNamespace(get_credential_state=AsyncMock(side_effect=credential_state))
    class Storage:
        def __init__(self):
            self.uploaded = []
            self.removed = []
        async def upload_object(self, **kwargs):
            self.uploaded.append(kwargs)
        async def stat_object(self, **kwargs):
            return SimpleNamespace()
        async def remove_object(self, **kwargs):
            self.removed.append(kwargs)
    storage = Storage()
    guard = AsyncMock()
    guard.scan_bytes.side_effect = AssertionError("Mail must not invoke guard")
    uows = lambda: UnitOfWork(pg_sessions)
    service = InboundMailReceptionService(uow_factory=uows, iam_client=iam,
        file_service_factory=lambda repo: FileService(repo, storage=storage, upload_guard=guard))
    identity = dict(mailbox_key=key, folder="INBOX", uidvalidity=5, owner="receiver-1")
    return SimpleNamespace(service=service, identity=identity, states=states, uows=uows, iam=iam, storage=storage, guard=guard)


async def bound_member(uows, *, local_role=2):
    user, subject = uuid4().hex, str(uuid4())
    async with uows() as uow:
        uow.session.add(User(id=user, id_role=local_role, status="active"))
        unit = Unit(name=uuid4().hex)
        uow.session.add(unit)
        await uow.session.flush()
        uow.session.add(UnitMember(id_unit=unit.id, id_user=user))
        uow.session.add(UserAuthAccount(id_user=user, provider="iam", external_subject_id=subject))
    return user, subject


def raw_mail(*, attachment=False):
    message = EmailMessage()
    message["From"] = "Компания <company@example.test>"
    message["Subject"] = "КП"
    message.set_content("Предложение")
    if attachment:
        message.add_attachment(uuid4().bytes, maintype="application", subtype="pdf", filename="КП.pdf")
    return message.as_bytes()


@pytest.mark.asyncio
async def test_reception_snapshots_verified_admins_and_commits_cursor_with_source(reception):
    ctx = reception
    admin, subject = await bound_member(ctx.uows, local_role=6)  # No local-role fallback.
    wrong, wrong_subject = await bound_member(ctx.uows, local_role=2)
    sa, sa_subject = await bound_member(ctx.uows, local_role=1)
    ctx.states[subject] = SimpleNamespace(role="admin", auth_status="active", role_active=True)
    ctx.states[wrong_subject] = SimpleNamespace(role="economist", auth_status="active", role_active=True)
    ctx.states[sa_subject] = SimpleNamespace(role="superadmin", auth_status="active", role_active=True)
    assert (await ctx.service.lease(**ctx.identity))["last_registered_uid"] == 0
    raw = raw_mail()
    result = await ctx.service.receive(**ctx.identity, imap_uid=1, raw=raw)
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(result["email_id"])
        assert item.routing_status == "unassigned" and item.message_id is None
        assert (await uow.inbound_offer_emails.get_content(item.id)).raw_mime == raw
        voters = {r.reviewer_user_id for r in await uow.inbound_offer_emails.list_reviewers(item.id)}
        assert admin in voters and wrong not in voters and sa not in voters
        cursor = await uow.mailbox_sync.get_or_create_locked(**{k: v for k, v in ctx.identity.items() if k != "owner"})
        assert cursor.last_registered_uid == 1
    # A duplicate acknowledgement does not fetch IAM roles or modify the electorate.
    ctx.iam.get_credential_state.reset_mock()
    assert (await ctx.service.receive(**ctx.identity, imap_uid=1, raw=raw))["created"] is False
    ctx.iam.get_credential_state.assert_not_awaited()
    await ctx.service.complete(**ctx.identity)


@pytest.mark.asyncio
async def test_lease_excludes_another_receiver_and_generation_change_requires_reconciliation(reception):
    ctx = reception
    await ctx.service.lease(**ctx.identity)
    with pytest.raises(Conflict):
        await ctx.service.lease(**(ctx.identity | {"owner": "receiver-2"}))
    with pytest.raises(Conflict):
        await ctx.service.lease(**(ctx.identity | {"uidvalidity": 6}))
    await ctx.service.complete(**ctx.identity)
    assert (await ctx.service.lease(**(ctx.identity | {"owner": "receiver-2"})))["last_registered_uid"] == 0


@pytest.mark.asyncio
async def test_iam_failure_cannot_commit_incomplete_voter_snapshot_or_advance_cursor(reception):
    ctx = reception
    await bound_member(ctx.uows)
    ctx.iam.get_credential_state.side_effect = AuthenticationUnavailable()
    await ctx.service.lease(**ctx.identity)
    with pytest.raises(AuthenticationUnavailable):
        await ctx.service.receive(**ctx.identity, imap_uid=1, raw=raw_mail())
    async with ctx.uows() as uow:
        cursor = await uow.mailbox_sync.get_or_create_locked(**{k: v for k, v in ctx.identity.items() if k != "owner"})
        assert cursor.last_registered_uid == 0
        assert await uow.inbound_offer_emails.find_delivery(**{k: v for k, v in ctx.identity.items() if k != "owner"}, imap_uid=1) is None


@pytest.mark.asyncio
async def test_preparation_retries_durable_source_and_preserves_normal_file_links(reception):
    ctx = reception
    await ctx.service.lease(**ctx.identity)
    raw = raw_mail(attachment=True)
    result = await ctx.service.receive(**ctx.identity, imap_uid=1, raw=raw)
    assert (await ctx.service.prepare_pending())["prepared"] >= 1
    ctx.guard.scan_bytes.assert_not_awaited()
    assert len(ctx.storage.uploaded) == 1
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(result["email_id"])
        assert item.processing_status == "processed" and "Предложение" in item.body
        ids = await uow.inbound_offer_emails.list_file_ids(item.id)
        assert len(ids) == 1
        assert (await uow.files.get_by_id(ids[0])).original_name == "КП.pdf"
    # Preparation and redelivery are both idempotent.
    await ctx.service.receive(**ctx.identity, imap_uid=1, raw=raw)
    await ctx.service.prepare_pending()
    assert len(ctx.storage.uploaded) == 1


@pytest.mark.asyncio
async def test_storage_failure_keeps_raw_and_retry_state(reception):
    ctx = reception
    await ctx.service.lease(**ctx.identity)
    raw = raw_mail(attachment=True)
    result = await ctx.service.receive(**ctx.identity, imap_uid=1, raw=raw)
    original = ctx.storage.upload_object
    ctx.storage.upload_object = AsyncMock(side_effect=OSError("storage offline"))
    await ctx.service.prepare_pending()
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(result["email_id"])
        assert item.processing_status == "retry" and item.attempts == 1
        assert item.last_error_code == "OSError"
        assert (await uow.inbound_offer_emails.get_content(item.id)).raw_mime == raw
        assert await uow.inbound_offer_emails.list_file_ids(item.id) == []
        item.next_attempt_at = None
    ctx.storage.upload_object = original
    await ctx.service.prepare_pending()
    async with ctx.uows() as uow:
        assert (await uow.inbound_offer_emails.get(result["email_id"])).processing_status == "processed"
