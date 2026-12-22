from email.message import EmailMessage
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from app.domain.exceptions import Conflict
from app.services import process_request_reply_use_case as module


@pytest.fixture
def inbound_context(monkeypatch):
    uow = AsyncMock()
    uow.__aenter__.return_value = uow
    uow.inbound_offer_emails.exists.return_value = False
    uow.profiles.get_active_contractor_by_mail.return_value = SimpleNamespace(id="company")
    uow.requests.get_by_id.return_value = SimpleNamespace(id="req", id_user="owner", status="open")
    uow.requests.is_hidden_for_contractor.return_value = False
    uow.offers.get_contractor_offer_for_request.return_value = SimpleNamespace(id=10, status="accepted")
    uow.offers.create.return_value = SimpleNamespace(id=11, status="submitted")
    uow.record_process_event = Mock()
    files = AsyncMock()
    files.create_offer_file.return_value = SimpleNamespace(id=20)
    monkeypatch.setattr(module, "FileService", lambda _repo: files)
    codec = AsyncMock()
    codec.extract_token_from_email.return_value = "reply-token"
    codec.parse_token.return_value = SimpleNamespace(user_id="company", request_id="req")
    service = module.ProcessRequestReplyUseCase(uow_factory=lambda: uow,
        inbox_service=AsyncMock(), reply_token_codec=codec)
    incoming = SimpleNamespace(uid="1", message_id="<unique@mail>", from_email="Company <company@example.invalid>",
        subject="КП", text="Предложение", message=EmailMessage(), attachments=[
            SimpleNamespace(original_name="КП.pdf", content_bytes=b"pdf", content_type="application/pdf")])
    return SimpleNamespace(uow=uow, files=files, service=service, incoming=incoming)


@pytest.mark.asyncio
@pytest.mark.parametrize("existing", [True, False])
async def test_email_imports_files_directly_to_offer_and_records_source(inbound_context, existing):
    ctx = inbound_context
    if not existing:
        ctx.uow.offers.get_contractor_offer_for_request.return_value = None
    assert await ctx.service._process_single_email(ctx.incoming) == (True, not existing, 1)
    offer_id = 10 if existing else 11
    ctx.uow.offers.attach_file.assert_awaited_once_with(offer_id=offer_id, file_id=20)
    ctx.uow.inbound_offer_emails.record.assert_awaited_once_with(message_id="<unique@mail>",
        offer_id=offer_id, sender_email="company@example.invalid", body="Предложение")
    ctx.uow.requests.lock_offer_lifecycle.assert_awaited_once_with(request_id="req")
    assert ctx.uow.record_process_event.call_args.args[0].event_type == ("offer.updated" if existing else "offer.created")


@pytest.mark.asyncio
async def test_duplicate_email_has_no_storage_or_offer_writes(inbound_context):
    ctx = inbound_context
    ctx.uow.inbound_offer_emails.exists.return_value = True
    assert await ctx.service._process_single_email(ctx.incoming) == (False, False, 0)
    ctx.files.prepare_bytes.assert_not_awaited()
    ctx.uow.offers.create.assert_not_awaited()
    ctx.uow.inbound_offer_emails.record.assert_not_awaited()


@pytest.mark.asyncio
async def test_scanner_failure_does_not_link_files_or_record_processed_email(inbound_context):
    ctx = inbound_context
    ctx.files.prepare_bytes.side_effect = Conflict("Файл не прошёл проверку")
    with pytest.raises(Conflict):
        await ctx.service._process_single_email(ctx.incoming)
    ctx.uow.offers.attach_file.assert_not_awaited()
    ctx.uow.inbound_offer_emails.record.assert_not_awaited()
    ctx.files.cleanup_tracked_objects.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["closed", "cancelled"])
async def test_email_cannot_modify_finalized_request(inbound_context, status):
    ctx = inbound_context
    ctx.uow.requests.get_by_id.return_value.status = status
    assert await ctx.service._process_single_email(ctx.incoming) == (False, False, 0)
    ctx.files.prepare_bytes.assert_not_awaited()
    ctx.uow.offers.create.assert_not_awaited()
