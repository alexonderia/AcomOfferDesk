from __future__ import annotations

from dataclasses import dataclass, field
from imaplib import IMAP4
from smtplib import SMTP
from typing import Protocol


class SmtpAuthenticator(Protocol):
    def authenticate_smtp(self, connection: SMTP) -> None: ...


class ImapAuthenticator(Protocol):
    def authenticate_imap(self, connection: IMAP4) -> None: ...


@dataclass(frozen=True, slots=True)
class PasswordAuthenticator:
    """Current authentication. Other mechanisms implement the same protocol ports."""

    username: str
    password: str = field(repr=False)

    def authenticate_smtp(self, connection: SMTP) -> None:
        connection.login(self.username, self.password)

    def authenticate_imap(self, connection: IMAP4) -> None:
        connection.login(self.username, self.password)
