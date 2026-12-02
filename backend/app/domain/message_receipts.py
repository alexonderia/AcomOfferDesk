from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol
from app.domain.offer_models import OfferMessageReader

class MessageReceiptRow(Protocol):
    read_at: datetime | None
    delivered_at: datetime | None


def resolve_message_type(*, has_text: bool, has_attachments: bool) -> str:
    if has_text and has_attachments:
        return 'mixed'
    if has_attachments:
        return 'file'
    return 'text'


def resolve_message_status(*, message_user_id: str, current_user_id: str, active_participant_user_ids: Sequence[str], receipts_by_user: dict[str, MessageReceiptRow]) -> str:
    if message_user_id != current_user_id:
        current_user_receipt = receipts_by_user.get(current_user_id)
        if current_user_receipt is None:
            return 'send'
        if current_user_receipt.read_at is not None:
            return 'read'
        if current_user_receipt.delivered_at is not None:
            return 'received'
        return 'send'
    recipient_ids = [user_id for user_id in active_participant_user_ids if user_id != current_user_id]
    if not recipient_ids:
        return 'read'
    if any((receipts_by_user.get(user_id) and receipts_by_user[user_id].read_at is not None for user_id in recipient_ids)):
        return 'read'
    if any((receipts_by_user.get(user_id) and receipts_by_user[user_id].delivered_at is not None for user_id in recipient_ids)):
        return 'received'
    return 'send'


def build_read_by(*, message_user_id: str, current_user_id: str, active_participant_user_ids: Sequence[str], receipts_by_user: dict[str, MessageReceiptRow], full_name_by_user_id: dict[str, str | None]) -> list[OfferMessageReader]:
    if message_user_id != current_user_id:
        return []
    readers: list[OfferMessageReader] = []
    for user_id in active_participant_user_ids:
        if user_id == current_user_id:
            continue
        receipt = receipts_by_user.get(user_id)
        if receipt is None or receipt.read_at is None:
            continue
        read_at = receipt.read_at
        if not isinstance(read_at, datetime):
            continue
        readers.append(OfferMessageReader(user_id=user_id, user_full_name=full_name_by_user_id.get(user_id), read_at=read_at))
    readers.sort(key=lambda item: item.read_at)
    return readers
