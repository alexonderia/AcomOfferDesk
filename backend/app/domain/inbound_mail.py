"""Inbound mail values and distribution invariants, independent of transports."""
from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime


@dataclass(frozen=True, slots=True)
class InboundMailDelivery:
    mailbox_key: str
    folder: str
    uidvalidity: int
    imap_uid: int
    sender_email: str
    subject: str
    raw_mime: bytes
    message_id: str | None = None
    body_text: str | None = None
    body_html: str | None = None
    reply_text: str = ""
    received_at: datetime | None = None
    headers: dict = field(default_factory=dict)

    def __post_init__(self) -> None:
        if not self.mailbox_key.strip() or not self.folder.strip():
            raise ValueError("Не указаны ящик или папка входящей почты")
        if self.uidvalidity <= 0 or self.imap_uid <= 0:
            raise ValueError("Некорректный идентификатор IMAP-доставки")
        if not self.raw_mime:
            raise ValueError("Пустое содержимое письма")


def resolve_routing_status(*, offer_id: int | None, decisions: Iterable[str]) -> str:
    """Assignment wins; an empty electorate must never count as unanimous spam."""
    if offer_id is not None:
        return "assigned"
    values = list(decisions)
    if any(value not in {"pending", "spam"} for value in values):
        raise ValueError("Неизвестное решение по письму")
    return "spam" if values and all(value == "spam" for value in values) else "unassigned"


@dataclass(frozen=True, slots=True)
class OfferEmailSummary:
    id: int
    sender_email: str
    subject: str
    received_at: datetime
