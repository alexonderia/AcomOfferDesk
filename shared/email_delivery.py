from __future__ import annotations

from dataclasses import dataclass
from collections.abc import Mapping
from datetime import datetime, timezone
from uuid import uuid4
import os

from shared.broker import RK_EMAIL_DELIVERY_FAILED, RK_EMAIL_DELIVERY_SUCCEEDED

EMAIL_DELIVERY_RESULT_EVENTS = {
    RK_EMAIL_DELIVERY_SUCCEEDED,
    RK_EMAIL_DELIVERY_FAILED,
}


def email_delivery_enabled(values: Mapping[str, object] | None = None) -> bool:
    values = os.environ if values is None else values
    value = str(values.get("EMAIL_ENABLED", "true")).strip().lower()
    if value in {"true", "1", "yes", "on", "t", "y"}:
        return True
    if value in {"false", "0", "no", "off", "f", "n"}:
        return False
    raise ValueError("EMAIL_ENABLED must be a boolean")


def business_email_delivery_enabled(values: Mapping[str, object] | None = None) -> bool:
    values = os.environ if values is None else values
    configured = values.get("BUSINESS_EMAIL_ENABLED")
    if configured is None or str(configured).strip() == "":
        return email_delivery_enabled(values)
    return email_delivery_enabled({"EMAIL_ENABLED": configured})


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def generate_correlation_id() -> str:
    return str(uuid4())


@dataclass(frozen=True, slots=True)
class EmailDeliveryResultEvent:
    event_type: str
    correlation_id: str
    recipient_user_id: str | None
    request_id: str | None
    offer_id: int | None
    to_email: str
    suppress_delivery_notification: bool
    operation_id: str | None
    operation_kind: str | None
    operation_expected_total: int | None
    safe_error_code: str | None
    safe_error_message: str | None
    occurred_at: str
