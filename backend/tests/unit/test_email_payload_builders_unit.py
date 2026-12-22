from __future__ import annotations

from datetime import datetime, timezone

from app.core.config import settings

from app.infrastructure.email.email_templates.email_contact_blocks import EmailContactInfo
from app.infrastructure.email.email_templates.request_notification_email import (
    build_request_notification_email_payload,
)
from app.infrastructure.email.email_templates.verification_email import (
    build_verification_email_payload,
)


def _deadline() -> datetime:
    return datetime(2026, 5, 12, 10, 30, tzinfo=timezone.utc)


def test_email_without_public_url_has_no_relative_font_request(monkeypatch) -> None:
    monkeypatch.setattr(settings, "web_base_url", None)
    monkeypatch.setattr(settings, "public_backend_base_url", None)
    payload = build_request_notification_email_payload(
        to_email="contractor@example.com", request_id="1", description="Тест", deadline_at=_deadline(), reply_token="test",
    )
    assert "maintenance-assets" not in payload.html_content
    assert "font-family:'Alabuga Sans',sans-serif" in payload.html_content


def test_request_notification_payload_contains_reply_instructions_token_and_warning() -> None:
    payload = build_request_notification_email_payload(
        to_email="contractor@example.com",
        request_id=42,
        description="Поставка оборудования",
        deadline_at=_deadline(),
        reply_token="reply.token",
        attachment_warning="Вложения не добавлены: размер превышает лимит",
    )

    assert payload.subject == "AcomOfferDesk — новая заявка №42"
    assert payload.reply_token == "reply.token"
    for content in (payload.text_content, payload.html_content):
        assert "Нажмите «Ответить»" in content
        assert "Прикрепите файл КП" in content
        assert "условия оплаты" in content
        assert "Сбор откликов до:" in content
        assert "приглашены" not in content
        assert "Перейти в систему" not in content
        assert "/login" not in content
        assert "презентаци" not in content
    assert "reply.token" not in payload.text_content
    assert "reply.token" not in payload.html_content
    assert "Внимание: Вложения не добавлены: размер превышает лимит" in payload.text_content
    assert "Вложения не добавлены: размер превышает лимит" in payload.html_content
    assert "None" not in payload.text_content
    assert "undefined" not in payload.text_content.lower()


def test_request_notification_payload_escapes_html_content() -> None:
    payload = build_request_notification_email_payload(
        to_email="contractor@example.com",
        request_id="9<script>",
        description='<b>Тест & "цена"</b>',
        deadline_at=_deadline(),
        reply_token=None,
        attachment_warning="<danger>",
    )

    assert "<b>Тест & \"цена\"</b>" not in payload.html_content
    assert "&lt;b&gt;Тест &amp; &quot;цена&quot;&lt;/b&gt;" in payload.html_content
    assert "9&lt;script&gt;" in payload.html_content
    assert "<danger>" not in payload.html_content
    assert "&lt;danger&gt;" in payload.html_content




def test_request_payload_without_account_includes_reply_instructions_without_invitation() -> None:
    payload = build_request_notification_email_payload(
        to_email="vendor@example.com",
        request_id=15,
        description="Поставка",
        deadline_at=_deadline(),
        reply_token=None,
        attachment_warning=None,
    )

    assert payload.subject == "AcomOfferDesk — новая заявка №15"
    assert "Поступила новая заявка №15." in payload.text_content
    for content in (payload.text_content, payload.html_content):
        assert "Нажмите «Ответить»" in content
        assert "приглашены" not in content
        assert "зарегистрируйтесь" not in content
        assert "Перейти в систему" not in content
        assert "не удаляйте строку" not in content
    assert payload.reply_token is None


def test_verification_payload_is_utf8_friendly_and_has_no_mojibake_markers() -> None:
    payload = build_verification_email_payload(
        to_email="user@example.com",
        verification_link="https://acom.example/verify-email?token=token-123",
        ttl_seconds=900,
        service_name="AcomOfferDesk",
    )

    assert payload.subject == "AcomOfferDesk — подтверждение электронной почты"
    assert "Подтвердите адрес по ссылке:" in payload.text_content
    assert "https://acom.example/verify-email?token=token-123" in payload.text_content
    assert "Если кнопка не работает, откройте ссылку вручную" in payload.html_content
    assert "\ufffd" not in payload.text_content
    assert "\ufffd" not in payload.html_content
    assert "вЂ" not in payload.subject
