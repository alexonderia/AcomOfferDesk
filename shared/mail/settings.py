from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
import os

from shared.email_delivery import email_delivery_enabled


@dataclass(frozen=True, slots=True)
class SmtpSettings:
    host: str = ""
    port: int = 465
    security: str = "auto"
    username: str = ""
    password: str = field(default="", repr=False)

    @property
    def is_configured(self) -> bool:
        return bool(self.host and self.username and self.password)

    def security_mode(self, *, auto_fallback: str = "plain") -> str:
        mode = self.security.strip().lower()
        if mode == "auto":
            return "ssl" if self.port == 465 else "starttls" if self.port == 587 else auto_fallback
        if mode == "none":
            return "plain"
        if mode not in {"ssl", "starttls", "plain"}:
            raise ValueError("SMTP_SECURITY must be auto, ssl, starttls or plain")
        return mode


@dataclass(frozen=True, slots=True)
class ImapSettings:
    host: str = ""
    port: int = 993
    username: str = ""
    password: str = field(default="", repr=False)
    mailbox: str = "INBOX"

    @property
    def is_configured(self) -> bool:
        return bool(self.host and self.username and self.password)


@dataclass(frozen=True, slots=True)
class MailSettings:
    enabled: bool
    from_address: str
    from_name: str
    smtp: SmtpSettings
    imap: ImapSettings

    @classmethod
    def from_mapping(cls, values: Mapping[str, object] | None = None) -> MailSettings:
        values = os.environ if values is None else values

        def text(key: str, default: str = "") -> str:
            value = values.get(key)
            return default if value is None else str(value)

        address = text("EMAIL_ADDRESS")
        password = text("EMAIL_APP_PASSWORD")
        return cls(
            enabled=email_delivery_enabled(values),
            from_address=address,
            from_name=text("EMAIL_FROM_NAME", "AcomOfferDesk"),
            smtp=SmtpSettings(
                host=text("SMTP_HOST"), port=int(text("SMTP_PORT", "465")),
                security=text("SMTP_SECURITY", "auto"), username=text("SMTP_USERNAME") or address, password=password,
            ),
            imap=ImapSettings(
                host=text("IMAP_HOST"), port=int(text("IMAP_PORT", "993")),
                username=text("IMAP_USERNAME", address), password=text("IMAP_PASSWORD", password),
                mailbox=text("IMAP_MAILBOX", "INBOX"),
            ),
        )
