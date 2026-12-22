from __future__ import annotations

import json
import smtplib
from types import SimpleNamespace
from unittest.mock import AsyncMock
from email.message import EmailMessage

import pytest

from mail_sender import consumers as worker_consumers
from mail_sender import email_sender as worker_email_sender
from mail_sender.email_sender import EmailSendResult
from shared.broker import RK_EMAIL


def test_long_signed_code_is_not_used_as_invalid_reply_address_local_part():
    reply_to = worker_email_sender._build_reply_to_address("offers@example.test", "Acom", "a" * 150)
    assert "+rt-" not in reply_to
    assert "offers@example.test" in reply_to


class _FakeMessageProcess:
    def __init__(self, owner: "_FakeIncomingMessage", *, requeue: bool) -> None:
        self._owner = owner
        self._requeue = requeue

    async def __aenter__(self):
        self._owner.process_requeue_args.append(self._requeue)
        self._owner.process_enter_count += 1
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        _ = (exc_type, exc, tb)
        self._owner.process_exit_count += 1


class _FakeIncomingMessage:
    def __init__(self, *, body: bytes, routing_key: str) -> None:
        self.body = body
        self.routing_key = routing_key
        self.process_requeue_args: list[bool] = []
        self.process_enter_count = 0
        self.process_exit_count = 0

    def process(self, requeue: bool = False) -> _FakeMessageProcess:
        return _FakeMessageProcess(self, requeue=requeue)


@pytest.fixture(autouse=True)
def _reset_worker_state(monkeypatch):
    worker_email_sender._recent_payloads_until.clear()
    worker_email_sender._recipient_spam_block_until.clear()
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_PORT", "465")
    monkeypatch.setenv("SMTP_SECURITY", "ssl")
    monkeypatch.setenv("EMAIL_ADDRESS", "noreply@example.com")
    monkeypatch.setenv("EMAIL_APP_PASSWORD", "password")
    monkeypatch.setenv("EMAIL_FROM_NAME", "AcomOfferDesk")


@pytest.mark.asyncio
async def test_sender_factory_sends_business_mail_with_auth_mail_disabled(monkeypatch):
    monkeypatch.setenv("EMAIL_ENABLED", "false")
    monkeypatch.setenv("BUSINESS_EMAIL_ENABLED", "true")
    transport = SimpleNamespace(send=AsyncMock())
    sender = worker_email_sender.build_email_sender(transport=transport)
    result = await sender({"to_email": "supplier@example.test", "subject": "Заявка", "text_content": "Текст"})
    assert result.success
    transport.send.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("header", ["In-Reply-To", "References"])
async def test_reply_without_quote_routes_from_serialized_message_id(monkeypatch, header):
    from email import message_from_bytes, policy
    from app.infrastructure.email.reply_token_codec import ReplyTokenCodec
    from app.infrastructure.email.email_templates.request_notification_email import build_request_notification_email_payload
    from app.infrastructure.email.email_templates.request_email_edit import apply_request_email_edit
    from app.domain.request_email import RequestEmailOverride
    from datetime import datetime

    monkeypatch.setenv("BUSINESS_EMAIL_ENABLED", "true")
    codec = ReplyTokenCodec(secret="header-routing-test-secret")
    token = await codec.create_request_token(request_id="header-only-request", ttl_seconds=300)
    payload = build_request_notification_email_payload(to_email="a@example.test", request_id="header-only-request",
        description="Поставка", deadline_at=datetime(2030, 1, 1), reply_token=token)
    edited = apply_request_email_edit(payload, RequestEmailOverride(payload.to_email, "Новая тема", "Изменённое письмо"))
    assert token not in edited.text_content and token not in edited.html_content
    transport = SimpleNamespace(send=AsyncMock())
    sender = worker_email_sender.build_email_sender(transport=transport)
    ids = []
    for recipient in ["a@example.test", "b@example.test"]:
        result = await sender(dict(to_email=recipient, subject=edited.subject,
            text_content=edited.text_content, html_content=edited.html_content, reply_token=token))
        assert result.success
        sent = message_from_bytes(transport.send.call_args.args[0].as_bytes(), policy=policy.default)
        ids.append(str(sent["Message-ID"]))
        assert token not in sent.get_body(preferencelist=("plain",)).get_content()
        reply = EmailMessage()
        reply[header] = ids[-1]
        reply.set_content("Ответ без цитаты и без кода в тексте")
        assert await codec.extract_request_ids(message_from_bytes(reply.as_bytes(), policy=policy.default)) == {"header-only-request"}
    assert ids[0] != ids[1]


@pytest.mark.asyncio
async def test_oversized_reply_header_is_rejected_without_sending_or_claiming_dedup(monkeypatch):
    monkeypatch.setenv("BUSINESS_EMAIL_ENABLED", "true")
    transport = SimpleNamespace(send=AsyncMock())
    sender = worker_email_sender.build_email_sender(transport=transport)
    payload = dict(to_email="a@example.test", subject="Тема", text_content="Текст", reply_token="a" * 1100 + ".signature")
    for _ in range(2):
        result = await sender(payload)
        assert not result.success and result.safe_error_code == "REPLY_CODE_TOO_LONG"
    transport.send.assert_not_awaited()


@pytest.mark.asyncio
async def test_consumer_handles_valid_email_payload_and_uses_no_requeue(monkeypatch):
    sent_payloads: list[dict] = []
    published_events: list[object] = []

    async def _fake_send_email(payload: dict) -> EmailSendResult:
        sent_payloads.append(payload)
        return EmailSendResult(success=True)

    async def _fake_publish(event) -> None:
        published_events.append(event)

    monkeypatch.setattr(worker_consumers, "send_email", _fake_send_email)
    monkeypatch.setattr(worker_consumers, "publish_email_delivery_result", _fake_publish)
    message = _FakeIncomingMessage(
        body=json.dumps(
            {
                "to_email": "a@example.com",
                "subject": "Hi",
                "text_content": "Body",
                "operation_id": "op-1",
                "operation_kind": "request.additional_email",
                "operation_expected_total": 2,
            }
        ).encode("utf-8"),
        routing_key=RK_EMAIL,
    )

    await worker_consumers.handle_message(message)

    assert sent_payloads == [
        {
            "to_email": "a@example.com",
            "subject": "Hi",
            "text_content": "Body",
            "operation_id": "op-1",
            "operation_kind": "request.additional_email",
            "operation_expected_total": 2,
        }
    ]
    assert len(published_events) == 1
    assert published_events[0].event_type == "email.delivery.succeeded"
    assert published_events[0].operation_id == "op-1"
    assert published_events[0].operation_kind == "request.additional_email"
    assert published_events[0].operation_expected_total == 2
    # ACK/retry is owned by ReliableConsumer, outside the SMTP delivery function.
    assert message.process_enter_count == 0


@pytest.mark.asyncio
async def test_consumer_ignores_invalid_json_payload(monkeypatch):
    async def _must_not_send_email(payload: dict) -> None:
        raise AssertionError(f"Unexpected send_email call: {payload}")

    monkeypatch.setattr(worker_consumers, "send_email", _must_not_send_email)
    message = _FakeIncomingMessage(body=b"{invalid-json", routing_key=RK_EMAIL)

    from shared.reliable_consumer import PermanentMessageError
    with pytest.raises(PermanentMessageError):
        await worker_consumers.handle_message(message)

    assert message.process_requeue_args == []


@pytest.mark.asyncio
async def test_consumer_ignores_non_dict_payload(monkeypatch):
    async def _must_not_send_email(payload: dict) -> None:
        raise AssertionError(f"Unexpected send_email call: {payload}")

    monkeypatch.setattr(worker_consumers, "send_email", _must_not_send_email)
    message = _FakeIncomingMessage(body=json.dumps(["not", "an", "object"]).encode("utf-8"), routing_key=RK_EMAIL)

    from shared.reliable_consumer import PermanentMessageError
    with pytest.raises(PermanentMessageError):
        await worker_consumers.handle_message(message)

    assert message.process_requeue_args == []


@pytest.mark.asyncio
async def test_consumer_generates_fallback_correlation_id(monkeypatch):
    published_events: list[object] = []

    async def _fake_send_email(payload: dict) -> EmailSendResult:
        _ = payload
        return EmailSendResult(success=False, safe_error_code="SMTP_DELIVERY_ERROR", safe_error_message="safe")

    async def _fake_publish(event) -> None:
        published_events.append(event)

    monkeypatch.setattr(worker_consumers, "send_email", _fake_send_email)
    monkeypatch.setattr(worker_consumers, "publish_email_delivery_result", _fake_publish)
    message = _FakeIncomingMessage(
        body=json.dumps({"to_email": "a@example.com", "subject": "Hi", "text_content": "Body"}).encode("utf-8"),
        routing_key=RK_EMAIL,
    )

    await worker_consumers.handle_message(message)

    assert len(published_events) == 1
    assert published_events[0].event_type == "email.delivery.failed"
    assert published_events[0].correlation_id


class _FakeSMTP:
    def __init__(self, attempts: list[EmailMessage], error_to_raise: BaseException | None = None) -> None:
        self._attempts = attempts
        self._error_to_raise = error_to_raise

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        _ = (exc_type, exc, tb)

    def ehlo(self) -> None:
        return None

    def starttls(self, context=None) -> None:
        _ = context

    def login(self, username: str, password: str) -> None:
        _ = (username, password)

    def send_message(self, message: EmailMessage, from_addr: str, to_addrs: list[str]) -> None:
        _ = (from_addr, to_addrs)
        self._attempts.append(message)
        if self._error_to_raise is not None:
            raise self._error_to_raise


@pytest.mark.asyncio
async def test_email_sender_skips_payload_without_mandatory_fields(monkeypatch):
    attempts: list[EmailMessage] = []
    monkeypatch.setattr(
        worker_email_sender.smtplib,
        "SMTP_SSL",
        lambda *args, **kwargs: _FakeSMTP(attempts),
    )

    await worker_email_sender.send_email({"to_email": "", "subject": "s", "text_content": "t"})
    await worker_email_sender.send_email({"to_email": "a@example.com", "subject": "", "text_content": "t"})
    await worker_email_sender.send_email({"to_email": "a@example.com", "subject": "s", "text_content": ""})

    assert attempts == []


@pytest.mark.asyncio
async def test_email_sender_sends_valid_payload(monkeypatch):
    attempts: list[EmailMessage] = []
    monkeypatch.setattr(
        worker_email_sender.smtplib,
        "SMTP_SSL",
        lambda *args, **kwargs: _FakeSMTP(attempts),
    )

    await worker_email_sender.send_email(
        {
            "to_email": "a@example.com",
            "subject": "Новая заявка",
            "text_content": "Текст письма",
            "html_content": "<p>Текст письма</p>",
        }
    )

    assert len(attempts) == 1
    assert attempts[0]["To"] == "a@example.com"
    assert attempts[0]["Subject"] == "Новая заявка"


@pytest.mark.asyncio
async def test_mailing_sends_separate_messages_without_exposing_other_recipients(monkeypatch):
    deliveries = []

    class SMTP(_FakeSMTP):
        def send_message(self, message, from_addr, to_addrs):
            deliveries.append((message, to_addrs))

    monkeypatch.setattr(worker_email_sender.smtplib, "SMTP_SSL", lambda *args, **kwargs: SMTP([]))
    for address in ["first@example.com", "second@example.com"]:
        result = await worker_email_sender.send_email({
            "to_email": address, "subject": "Заявка", "text_content": "Содержание заявки",
        })
        assert result.success

    assert len(deliveries) == 2
    for (message, envelope), address in zip(deliveries, ["first@example.com", "second@example.com"]):
        assert envelope == [address]
        assert str(message["To"]) == address
        assert message["Cc"] is None
        assert message["Bcc"] is None
        other = "second@example.com" if address.startswith("first") else "first@example.com"
        assert other not in message.as_string()


@pytest.mark.asyncio
async def test_email_sender_transient_error_allows_retry(monkeypatch):
    attempts: list[EmailMessage] = []
    error = smtplib.SMTPServerDisconnected("Connection lost")
    monkeypatch.setattr(
        worker_email_sender.smtplib,
        "SMTP_SSL",
        lambda *args, **kwargs: _FakeSMTP(attempts, error_to_raise=error),
    )

    payload = {"to_email": "a@example.com", "subject": "Subject", "text_content": "Body"}
    await worker_email_sender.send_email(payload)
    await worker_email_sender.send_email(payload)

    assert len(attempts) == 2


@pytest.mark.asyncio
async def test_email_sender_spam_rejection_activates_recipient_cooldown(monkeypatch):
    attempts: list[EmailMessage] = []
    error = smtplib.SMTPDataError(554, b"5.7.1 spam suspicion")
    monkeypatch.setattr(
        worker_email_sender.smtplib,
        "SMTP_SSL",
        lambda *args, **kwargs: _FakeSMTP(attempts, error_to_raise=error),
    )

    payload = {"to_email": "spam@example.com", "subject": "Subject", "text_content": "Body"}
    await worker_email_sender.send_email(payload)
    await worker_email_sender.send_email(payload)

    assert len(attempts) == 1


def test_format_recipient_log_uses_recipient_user_id_when_context_missing() -> None:
    formatted = worker_email_sender._format_recipient_log(
        {
            "to_email": "user@example.com",
            "recipient_user_id": "contractor-1",
        }
    )

    assert "зарегистрированный пользователь" in formatted
    assert "login=contractor-1" in formatted
    assert "не зарегистрирован" not in formatted


def test_format_recipient_log_marks_unknown_recipient_as_external() -> None:
    formatted = worker_email_sender._format_recipient_log({"to_email": "guest@example.com"})

    assert "внешний получатель" in formatted
