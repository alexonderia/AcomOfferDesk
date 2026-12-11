import pytest
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock
from pydantic import ValidationError

from app.schemas.requests import RequestEmailOptionsPayload
from app.domain.request_email import RequestEmailOverride
from app.infrastructure.email.email_message_payload import EmailMessagePayload
from app.infrastructure.email.email_templates.request_email_edit import apply_request_email_edit, editable_request_email_text
from app.infrastructure.email.email_templates.request_notification_email import _reply_token_mail_footer_text


@pytest.mark.parametrize("subject,body", [("\r\nBcc: other@example.com", "Текст"), (" ", "Текст"), ("Тема", " ")])
def test_email_editor_rejects_empty_content_and_header_injection(subject, body):
    with pytest.raises(ValidationError):
        RequestEmailOptionsPayload(overrides=[dict(to_email="test@example.com", subject=subject, body_text=body)])


def test_email_editor_normalizes_addresses_without_changing_content():
    options = RequestEmailOptionsPayload(
        excluded_emails=[" Hidden@EXAMPLE.com "],
        overrides=[dict(to_email=" User@EXAMPLE.com ", subject=" Тема ", body_text=" Строка 1\nСтрока 2 ")],
    ).to_domain()
    assert options.excluded_emails == ["hidden@example.com"]
    edit, = options.overrides
    assert edit.to_email == "user@example.com"
    assert edit.subject == "Тема"
    assert edit.body_text == "Строка 1\nСтрока 2"


def test_subject_edit_preserves_template_and_server_reply_footer():
    payload = EmailMessagePayload(
        to_email="test@example.com", subject="Исходная тема", reply_token="server.token",
        text_content="Текст письма" + _reply_token_mail_footer_text(reply_token="server.token"),
        html_content="<p>Исходный шаблон</p>",
    )
    edited = apply_request_email_edit(payload, RequestEmailOverride(payload.to_email, "Новая тема", editable_request_email_text(payload)))
    assert edited.subject == "Новая тема"
    assert edited.html_content == payload.html_content
    assert edited.text_content == payload.text_content
    assert edited.reply_token == payload.reply_token


@pytest.mark.asyncio
@pytest.mark.parametrize("receiver_enabled", [True, False])
async def test_external_recipient_gets_request_code_only_with_new_receiver(monkeypatch, receiver_enabled):
    from app.core.config import settings
    from app.infrastructure.email.reply_token_codec import ReplyTokenCodec
    from app.services.send_request_notification_email import NotificationRecipient, SendRequestNotificationEmailUseCase

    monkeypatch.setattr(settings, "email_enabled", True)
    monkeypatch.setattr(settings, "mail_receiver_enabled", receiver_enabled)
    monkeypatch.setattr(settings, "reply_email_token_secret", "test-request-reply-secret")
    sender = SimpleNamespace(send_email=AsyncMock())
    service = SendRequestNotificationEmailUseCase(
        request_repository=SimpleNamespace(get_by_id=AsyncMock(return_value=SimpleNamespace(
            id_user="owner", description="Закупка", deadline_at=datetime(2030, 1, 1)))),
        profile_repository=SimpleNamespace(list_active_contractor_email_recipients=AsyncMock(return_value=[])),
        users=None, email_service=sender, file_service=object(),
    )
    service._build_recipients = AsyncMock(return_value=[NotificationRecipient("external@example.test", None, False)])
    service._build_request_attachments = AsyncMock(return_value=([], None))
    preview = await service.preview(request_id="17", request_owner_user_id="owner", description="Закупка",
        deadline_at=datetime(2030, 1, 1), attachments=[], additional_emails=["external@example.test"],
        hidden_contractor_ids=[], include_verified_contractors=False)
    assert "Код ответа будет добавлен" not in preview.messages[0].text_content
    result = await service.execute(request_id="17", contractor_role_id=3, additional_emails=["external@example.test"])
    assert result.expected_total == 1 and result.immediate_failure_count == 0
    sent = sender.send_email.call_args.kwargs
    if receiver_enabled:
        claims = await ReplyTokenCodec(secret=settings.reply_email_token_secret).parse_token(sent["reply_token"])
        assert claims.request_id == "17" and claims.user_id is None
        assert sent["reply_token"] not in sent["text_content"]
        assert sent["reply_token"] not in sent["html_content"]
    else:
        assert sent["reply_token"] is None
