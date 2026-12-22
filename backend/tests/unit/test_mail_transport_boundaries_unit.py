from __future__ import annotations

import asyncio
from email.message import EmailMessage
import imaplib
import smtplib
import threading

import pytest

from app.core.config import Settings
from app.infrastructure.email.factory import build_imap_inbox_service, build_sensitive_email_service
from app.infrastructure.email.queued_email_sender import QueuedEmailSender
from mail_sender import email_sender
from shared.mail.auth import PasswordAuthenticator
from shared.mail.settings import MailSettings, SmtpSettings
from shared.mail.smtp import SmtpTransport


def mail_settings(**overrides):
    return MailSettings.from_mapping({
        "EMAIL_ENABLED": "true", "EMAIL_ADDRESS": "sender@example.test", "EMAIL_FROM_NAME": "Acom",
        "EMAIL_APP_PASSWORD": "private-password", "SMTP_HOST": "smtp.example.test", "SMTP_PORT": "465",
        "SMTP_SECURITY": "ssl", "IMAP_HOST": "imap.example.test", **overrides,
    })


@pytest.mark.parametrize("security,port,fallback,expected", [
    ("ssl", 465, "plain", "ssl"), ("starttls", 587, "plain", "starttls"),
    ("plain", 25, "plain", "plain"), ("none", 25, "plain", "plain"),
    ("auto", 465, "plain", "ssl"), ("auto", 587, "plain", "starttls"),
    ("auto", 25, "plain", "plain"), ("auto", 25, "starttls", "starttls"),
])
@pytest.mark.asyncio
async def test_smtp_authentication_is_injected_after_tls_and_io_is_offloaded(monkeypatch, security, port, fallback, expected):
    calls = []
    main_thread = threading.get_ident()

    class Connection:
        def __init__(self, *_args, **_kwargs):
            assert threading.get_ident() != main_thread
        def __enter__(self):
            return self
        def __exit__(self, *_args):
            calls.append("close")
        def ehlo(self):
            calls.append("ehlo")
        def starttls(self, **_kwargs):
            calls.append("tls")
        def login(self, *_args):
            pytest.fail("Injected authentication must own authentication")
        def send_message(self, message, **kwargs):
            calls.append((message["Subject"], kwargs["to_addrs"]))

    class Auth:
        def authenticate_smtp(self, connection):
            calls.append("auth")

    monkeypatch.setattr(smtplib, "SMTP_SSL", Connection)
    monkeypatch.setattr(smtplib, "SMTP", Connection)
    message = EmailMessage()
    message["Subject"] = "Test"
    transport = SmtpTransport(SmtpSettings("host", port, security), authenticator=Auth(), auto_fallback=fallback)
    await transport.send(message, from_address="from@example.test", to_addresses=["to@example.test"])
    prefix = ["ehlo", "tls", "ehlo"] if expected == "starttls" else []
    assert calls == prefix + ["auth", ("Test", ["to@example.test"]), "close"]


@pytest.mark.asyncio
async def test_smtp_authentication_failure_does_not_send_or_fall_back(monkeypatch):
    calls = []
    class Connection:
        def __init__(self, *_args, **_kwargs): pass
        def __enter__(self): return self
        def __exit__(self, *_args): calls.append("close")
        def login(self, *_args): pytest.fail("No password fallback")
        def send_message(self, *_args, **_kwargs): pytest.fail("Cannot send after failed auth")
    class Auth:
        def authenticate_smtp(self, connection):
            raise smtplib.SMTPAuthenticationError(535, b"denied")
    monkeypatch.setattr(smtplib, "SMTP_SSL", Connection)
    with pytest.raises(smtplib.SMTPAuthenticationError):
        await SmtpTransport(SmtpSettings("host"), authenticator=Auth()).send(
            EmailMessage(), from_address="from", to_addresses=["to"],
        )
    assert calls == ["close"]


@pytest.mark.asyncio
async def test_imap_factory_accepts_injected_auth_without_password(monkeypatch):
    calls = []
    class Connection:
        def __init__(self, host, port): calls.append((host, port))
        def login(self, *_args): pytest.fail("Injected auth must own authentication")
        def select(self, mailbox): calls.append(mailbox)
        def uid(self, *_args): return "OK", [b""]
        def close(self): calls.append("close")
        def logout(self): calls.append("logout")
    class Auth:
        def authenticate_imap(self, connection): calls.append("auth")
    monkeypatch.setattr(imaplib, "IMAP4_SSL", Connection)
    service = build_imap_inbox_service(mail=mail_settings(EMAIL_APP_PASSWORD=""), authenticator=Auth())
    assert await service.read_unseen() == []
    assert calls == [("imap.example.test", 993), "auth", "INBOX", "close", "logout"]


def test_password_auth_uses_protocol_specific_connection_and_hides_secret():
    calls = []
    class Connection:
        def login(self, username, password): calls.append((username, password))
    auth = PasswordAuthenticator("mail-user", "secret-password")
    auth.authenticate_smtp(Connection())
    auth.authenticate_imap(Connection())
    assert calls == [("mail-user", "secret-password")] * 2
    assert "secret-password" not in repr(auth)


def test_backend_and_worker_share_mail_settings_and_imap_fallbacks():
    parameters = {
        "EMAIL_ENABLED": True, "EMAIL_ADDRESS": "mail-user", "EMAIL_APP_PASSWORD": "secret-password",
        "EMAIL_FROM_NAME": "Acom", "SMTP_HOST": "smtp", "SMTP_PORT": 587, "SMTP_SECURITY": "starttls",
        "IMAP_HOST": "imap", "IMAP_PORT": 993, "IMAP_MAILBOX": "Replies",
    }
    backend = Settings(_env_file=None, **parameters)
    assert backend.mail == MailSettings.from_mapping(parameters)
    assert backend.mail.imap.is_configured
    assert "secret-password" not in repr(backend.mail)


def test_smtp_login_can_differ_from_from_address_without_changing_imap_fallback():
    parameters = {"EMAIL_ENABLED": True, "EMAIL_ADDRESS": "offers@company.test",
                  "EMAIL_APP_PASSWORD": "secret-password", "SMTP_HOST": "smtp",
                  "SMTP_USERNAME": r"DOMAIN\service-user"}
    backend = Settings(_env_file=None, **parameters)
    worker = MailSettings.from_mapping(parameters)
    assert backend.mail == worker
    assert worker.smtp.username == r"DOMAIN\service-user"
    assert worker.from_address == worker.imap.username == "offers@company.test"
    assert mail_settings(SMTP_USERNAME="").smtp.username == "sender@example.test"


@pytest.mark.asyncio
async def test_queued_sender_does_not_need_transport_credentials():
    published = []
    async def publish(route, payload): published.append((route, payload))
    sender = QueuedEmailSender(from_address="from", from_name="Acom", publisher=publish)
    await sender.send_email("to", "subject", "body")
    assert published[0][0] == "email.send"
    assert published[0][1]["from_address"] == "from"
    assert not {"password", "access_token", "smtp_host"} & published[0][1].keys()


@pytest.mark.asyncio
async def test_sensitive_and_worker_paths_share_transport_injection_and_preserve_delivery_policy():
    calls = []
    class Transport:
        active = 0
        async def send(self, message, **kwargs):
            self.active += 1
            assert self.active == 1
            await asyncio.sleep(0)
            calls.append((message["To"], kwargs["to_addresses"]))
            self.active -= 1
    transport = Transport()
    mail = mail_settings(EMAIL_APP_PASSWORD="")
    sensitive = build_sensitive_email_service(mail=mail, transport=transport)
    await sensitive.send_email(to_email="sensitive@example.test", subject="Action", text_content="link", html_content="link")
    sender = email_sender.build_email_sender(mail=mail, transport=transport)
    results = await asyncio.gather(*(sender({
        "to_email": f"recipient-{i}@example.test", "subject": "Subject", "text_content": "Body",
    }) for i in range(3)))
    assert all(result.success for result in results)
    assert len(calls) == 4
    assert all([str(recipient)] == addresses for recipient, addresses in calls)


@pytest.mark.asyncio
async def test_backend_and_worker_factories_wire_custom_auth_without_password(monkeypatch):
    calls = []
    class Connection:
        def __init__(self, *_args, **_kwargs): pass
        def __enter__(self): return self
        def __exit__(self, *_args): pass
        def login(self, *_args): pytest.fail("No password login with an injected authenticator")
        def send_message(self, message, **_kwargs): calls.append(str(message["To"]))
    class Auth:
        def authenticate_smtp(self, connection): calls.append("auth")
    monkeypatch.setattr(smtplib, "SMTP_SSL", Connection)
    mail = mail_settings(EMAIL_APP_PASSWORD="")
    await build_sensitive_email_service(mail=mail, authenticator=Auth()).send_email(
        to_email="sensitive@example.test", subject="Action", text_content="link", html_content="link",
    )
    sender = email_sender.build_email_sender(mail=mail, authenticator=Auth())
    result = await sender({"to_email": "custom-auth@example.test", "subject": "Subject", "text_content": "Body"})
    assert result.success
    assert calls == ["auth", "sensitive@example.test", "auth", "custom-auth@example.test"]


@pytest.mark.asyncio
async def test_disabled_factories_do_not_authenticate_or_send():
    class Transport:
        async def send(self, *_args, **_kwargs): pytest.fail("Disabled mail must not send")
    mail = mail_settings(EMAIL_ENABLED=False, EMAIL_APP_PASSWORD="")
    transport = Transport()
    await build_sensitive_email_service(mail=mail, transport=transport).send_email(
        to_email="recipient", subject="Action", text_content="link", html_content="link",
    )
    sender = email_sender.build_email_sender(mail=mail, transport=transport)
    result = await sender({"to_email": "recipient", "subject": "Subject", "text_content": "Body"})
    assert not result.success and result.safe_error_code == "EMAIL_DISABLED"


@pytest.mark.asyncio
async def test_worker_does_not_log_raw_authentication_error(caplog):
    class Transport:
        async def send(self, *_args, **_kwargs):
            raise smtplib.SMTPAuthenticationError(535, b"private-authentication-response")
    sender = email_sender.build_email_sender(mail=mail_settings(), transport=Transport())
    result = await sender({"to_email": "rejected-auth@example.test", "subject": "Subject", "text_content": "Body"})
    assert not result.success
    assert "private-authentication-response" not in caplog.text
