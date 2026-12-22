from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from fastapi import FastAPI

from app.api.internal_mail import get_mail_reception_service, router
from app.core.config import settings
from app.infrastructure.email.inbound_mime import message_bodies, parse_mime
from app.services.files import FileService
from app.domain.exceptions import Conflict


@pytest.fixture
def context(monkeypatch):
    monkeypatch.setattr(settings, "mail_receiver_enabled", True)
    monkeypatch.setattr(settings, "mail_receiver_service_token", "x" * 40)
    monkeypatch.setattr(settings, "mail_max_message_bytes", 20)
    service = AsyncMock()
    service.receive.return_value = {"email_id": 1, "created": True}
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_mail_reception_service] = lambda: service
    return app, service


@pytest.mark.asyncio
async def test_internal_mail_requires_separate_token_and_enabled_flag(context, monkeypatch):
    app, service = context
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://backend") as client:
        assert (await client.post("/internal/mail/process-pending")).status_code == 403
        monkeypatch.setattr(settings, "mail_receiver_enabled", False)
        assert (await client.post("/internal/mail/process-pending", headers={"X-Acom-Mail-Token": "x" * 40})).status_code == 403
    service.prepare_pending.assert_not_awaited()


@pytest.mark.asyncio
async def test_raw_mail_size_limit_before_service_call(context):
    app, service = context
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://backend") as client:
        params = dict(mailbox_key="primary", folder="INBOX", uidvalidity=5, imap_uid=1, owner="receiver")
        response = await client.post("/internal/mail/receive", params=params, content=b"x" * 21,
                                    headers={"X-Acom-Mail-Token": "x" * 40})
        assert response.status_code == 413
        service.receive.assert_not_awaited()
        response = await client.post("/internal/mail/receive", params=params, content=b"mail",
                                    headers={"X-Acom-Mail-Token": "x" * 40})
        assert response.status_code == 200
        assert service.receive.await_args.kwargs["raw"] == b"mail"


@pytest.mark.asyncio
async def test_dedicated_ingress_does_not_require_enabling_auth_mail(context, monkeypatch):
    app, service = context
    monkeypatch.setattr(settings, "email_enabled", False)
    service.prepare_pending.return_value = {"prepared": 0}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://backend") as client:
        response = await client.post("/internal/mail/process-pending", headers={"X-Acom-Mail-Token": "x" * 40})
    assert response.status_code == 200
    assert settings.email_enabled is False


def test_nul_bytes_remain_in_source_but_not_in_postgres_text_fields():
    from app.infrastructure.email.inbound_mime import message_metadata
    raw = b"Subject: unsafe\x00subject\r\n\r\ntext\x00body"
    message = parse_mime(raw)
    assert "\x00" not in message_metadata(message)["subject"]
    assert "\x00" not in message_bodies(message)[0]


def test_html_only_mail_and_unknown_charset_are_preserved_as_text():
    message = parse_mime(b'Content-Type: text/html; charset=unknown-charset\r\n\r\n<p>Hello</p><script>secret()</script>')
    plain, html, readable = message_bodies(message)
    assert not plain and "<script>" in html
    assert readable == "Hello"


def test_new_reply_text_excludes_quote_but_keeps_original_body():
    message = parse_mime(b"Content-Type: text/plain\r\n\r\nNew offer\r\n> Original request code")
    plain, _, readable = message_bodies(message)
    assert "Original request code" in plain
    assert readable == "New offer"


def test_prechecked_mail_path_does_not_disable_guard_for_other_uploads(monkeypatch):
    guard = AsyncMock()
    files = FileService(storage=Mock(), upload_guard=guard)
    monkeypatch.setattr(settings, "mail_attachments_prechecked", False)
    with pytest.raises(Conflict):
        files.prepare_prechecked_mail_bytes(original_name="КП.pdf", content_bytes=b"pdf", mime_type="application/pdf")
    monkeypatch.setattr(settings, "mail_attachments_prechecked", True)
    upload = files.prepare_prechecked_mail_bytes(original_name="КП.pdf", content_bytes=b"pdf", mime_type="application/pdf")
    assert upload.content_bytes == b"pdf" and len(upload.content_sha256) == 64
    guard.scan_bytes.assert_not_called()
