"""Backend composition for queued, sensitive and inbound mail paths."""
from app.core.config import settings
from app.infrastructure.email.imap_inbox_service import IMAPInboxService
from app.infrastructure.email.queued_email_sender import QueuedEmailSender
from app.infrastructure.email.sensitive_email_service import SensitiveEmailService
from shared.mail.auth import ImapAuthenticator, SmtpAuthenticator
from shared.mail.settings import MailSettings
from shared.mail.smtp import MailTransport, SmtpTransport


def build_queued_email_sender() -> QueuedEmailSender:
    return QueuedEmailSender(
        from_address=settings.email_address, from_name=settings.email_from_name,
        enabled=lambda: settings.business_mail_enabled,
    )


def build_sensitive_email_service(
    *, mail: MailSettings | None = None, authenticator: SmtpAuthenticator | None = None,
    transport: MailTransport | None = None,
) -> SensitiveEmailService:
    enabled = (lambda: settings.email_enabled) if mail is None else mail.enabled
    mail = settings.mail if mail is None else mail
    return SensitiveEmailService(
        from_address=mail.from_address, from_name=mail.from_name, enabled=enabled,
        transport=transport if transport is not None else SmtpTransport(
            mail.smtp, authenticator=authenticator, auto_fallback="starttls",
        ),
    )


def build_imap_inbox_service(
    *, mail: MailSettings | None = None, authenticator: ImapAuthenticator | None = None,
    poll_limit: int | None = None,
) -> IMAPInboxService:
    mail = settings.mail if mail is None else mail
    if not mail.imap.host:
        raise ValueError("IMAP host is not configured")
    if authenticator is None and not mail.imap.is_configured:
        raise ValueError("IMAP credentials are not configured")
    return IMAPInboxService(
        host=mail.imap.host, port=mail.imap.port,
        username=mail.imap.username, password=mail.imap.password, mailbox=mail.imap.mailbox,
        authenticator=authenticator,
        poll_limit=settings.request_mailbox_poll_limit if poll_limit is None else poll_limit,
    )
