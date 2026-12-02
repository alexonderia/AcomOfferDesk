from __future__ import annotations

import asyncio
from email.message import EmailMessage
import smtplib
import ssl
from typing import Protocol

from shared.mail.auth import PasswordAuthenticator, SmtpAuthenticator
from shared.mail.settings import SmtpSettings


class MailTransport(Protocol):
    async def send(self, message: EmailMessage, *, from_address: str, to_addresses: list[str]) -> None: ...


class SmtpTransport:
    """Own a single SMTP attempt; the caller owns retries and outcome classification."""

    def __init__(
        self, settings: SmtpSettings, *, authenticator: SmtpAuthenticator | None = None,
        auto_fallback: str = "plain",
    ) -> None:
        self._settings = settings
        self._authenticator = authenticator if authenticator is not None else PasswordAuthenticator(
            settings.username, settings.password,
        )
        self._auto_fallback = auto_fallback

    async def send(self, message: EmailMessage, *, from_address: str, to_addresses: list[str]) -> None:
        await asyncio.to_thread(self._send_sync, message, from_address, to_addresses)

    def _send_sync(self, message: EmailMessage, from_address: str, to_addresses: list[str]) -> None:
        mode = self._settings.security_mode(auto_fallback=self._auto_fallback)
        context = ssl.create_default_context()
        if mode == "ssl":
            connection = smtplib.SMTP_SSL(self._settings.host, self._settings.port, timeout=20, context=context)
        else:
            connection = smtplib.SMTP(self._settings.host, self._settings.port, timeout=20)
        with connection:
            if mode == "starttls":
                connection.ehlo()
                connection.starttls(context=context)
                connection.ehlo()
            self._authenticator.authenticate_smtp(connection)
            connection.send_message(message, from_addr=from_address, to_addrs=to_addresses)
