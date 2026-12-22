from __future__ import annotations

from collections.abc import Callable
from email.message import EmailMessage
from email.utils import formataddr

from app.core.config import settings
from shared.mail.settings import SmtpSettings
from shared.mail.smtp import MailTransport, SmtpTransport


class SensitiveEmailDeliveryError(RuntimeError):
    """Sanitized failure that cannot retain a secret-bearing email payload."""


class SensitiveEmailService:
    """Send secret-bearing mail directly so tokens never rest in a broker queue."""

    def __init__(
        self,
        *,
        smtp_host: str = "",
        smtp_port: int = 465,
        smtp_security: str = "auto",
        username: str = "",
        password: str = "",
        from_address: str,
        from_name: str,
        transport: MailTransport | None = None,
        enabled: bool | Callable[[], bool] | None = None,
    ) -> None:
        self._from_address = from_address
        self._from_name = from_name
        self._enabled = enabled if enabled is not None else lambda: settings.email_enabled
        self._transport = transport if transport is not None else SmtpTransport(
            SmtpSettings(smtp_host, smtp_port, smtp_security, username, password),
            auto_fallback="starttls",
        )

    async def send_email(
        self,
        *,
        to_email: str,
        subject: str,
        text_content: str,
        html_content: str,
    ) -> None:
        if not (self._enabled() if callable(self._enabled) else self._enabled):
            return
        try:
            message = self._build_message(to_email, subject, text_content, html_content)
            await self._transport.send(message, from_address=self._from_address, to_addresses=[to_email])
        except Exception:
            raise SensitiveEmailDeliveryError("Sensitive email delivery failed") from None

    def _build_message(
        self,
        to_email: str,
        subject: str,
        text_content: str,
        html_content: str,
    ) -> EmailMessage:
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = formataddr((self._from_name, self._from_address))
        message["To"] = to_email
        message.set_content(text_content, subtype="plain", charset="utf-8")
        message.add_alternative(html_content, subtype="html", charset="utf-8")

        return message
