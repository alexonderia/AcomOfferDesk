"""Compatibility constructor. New callers use the queued sender factory."""
from app.core.config import settings
from app.infrastructure.email.queued_email_sender import QueuedEmailSender
from app.infrastructure.notification_publisher import publish_notification


class SMTPEmailService(QueuedEmailSender):
    def __init__(
        self, *, smtp_host: str, smtp_port: int, username: str, password: str,
        from_address: str, from_name: str,
    ) -> None:
        super().__init__(
            from_address=from_address, from_name=from_name,
            enabled=lambda: settings.business_mail_enabled, publisher=publish_notification,
        )
