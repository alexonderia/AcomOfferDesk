from __future__ import annotations

import json
import logging
from collections.abc import Awaitable, Callable

from aio_pika.abc import AbstractIncomingMessage

from .email_sender import EmailSendResult, send_email
from .result_publisher import publish_email_delivery_result
from shared.broker import RK_EMAIL, RK_EMAIL_DELIVERY_FAILED, RK_EMAIL_DELIVERY_SUCCEEDED
from shared.email_delivery import EmailDeliveryResultEvent, generate_correlation_id, utc_now_iso
from shared.normalization import as_optional_int as _as_optional_int
from shared.normalization import normalize_optional_str as _normalize_optional_str

logger = logging.getLogger(__name__)


class EmailResultPending(Exception):
    def __init__(self, event: EmailDeliveryResultEvent):
        self.event = event


async def handle_message(
    message: AbstractIncomingMessage, *, sender: Callable[[dict], Awaitable[EmailSendResult]] | None = None,
) -> None:
    from shared.reliable_consumer import PermanentMessageError
    if getattr(message, "redelivered", False):
        raise PermanentMessageError("smtp_outcome_unknown")
    try:
        payload = json.loads(message.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise PermanentMessageError("invalid_json") from exc
    if not isinstance(payload, dict) or message.routing_key != RK_EMAIL:
        raise PermanentMessageError("unsupported_email_payload")
    correlation_id = str(payload.get("correlation_id") or "").strip() or generate_correlation_id()
    try:
        result = await (send_email if sender is None else sender)(payload)
    except Exception as exc:
        raise PermanentMessageError("smtp_outcome_unknown") from exc
    event = EmailDeliveryResultEvent(
        event_type=RK_EMAIL_DELIVERY_SUCCEEDED if result.success else RK_EMAIL_DELIVERY_FAILED,
        correlation_id=correlation_id,
        recipient_user_id=str(payload.get("recipient_user_id") or payload.get("initiator_user_id") or "").strip() or None,
        request_id=_normalize_optional_str(payload.get("request_id")),
        offer_id=_as_optional_int(payload.get("offer_id")),
        to_email=str(payload.get("to_email") or "").strip(),
        suppress_delivery_notification=bool(payload.get("suppress_delivery_notification")),
        operation_id=_normalize_optional_str(payload.get("operation_id")),
        operation_kind=_normalize_optional_str(payload.get("operation_kind")),
        operation_expected_total=_as_optional_int(payload.get("operation_expected_total")),
        safe_error_code=result.safe_error_code,
        safe_error_message=result.safe_error_message,
        occurred_at=utc_now_iso(),
    )
    try:
        await publish_email_delivery_result(event)
    except Exception as exc:
        # Preserve the known SMTP result. Recovery must publish this result only,
        # never repeat SMTP because the result broker was temporarily unavailable.
        raise EmailResultPending(event) from exc
