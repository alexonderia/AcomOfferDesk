import pytest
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
