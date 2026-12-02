from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

REQUEST_STATUS_LABELS = {
    "open": "открыта",
    "review": "на рассмотрении",
    "closed": "закрыта",
    "cancelled": "отменена",
}

OFFER_STATUS_LABELS = {
    "submitted": "на рассмотрении",
    "accepted": "принят",
    "rejected": "отклонён",
    "deleted": "удалён",
}

def format_request_status(status: str | None) -> str:
    if not status:
        return "не указан"
    return REQUEST_STATUS_LABELS.get(status, status)

def format_offer_status(status: str | None) -> str:
    if not status:
        return "не указан"
    return OFFER_STATUS_LABELS.get(status, status)

def format_request_owner_warning(*, request_status: str, owner_status: str | None) -> str | None:
    if request_status not in {"open", "review"} or owner_status not in {"inactive", "blacklist"}:
        return None
    reason = "неактивен" if owner_status == "inactive" else "в чёрном списке"
    return f"Заявка не распределена: ответственный сотрудник {reason}. Требуется назначить ответственного."

@dataclass(frozen=True)
class RequestEditInput:
    status: str | None = None
    deadline_at: datetime | None = None
    owner_user_id: str | None = None
    initial_amount: float | None = None
    final_amount: float | None = None
    id_plan: int | None = None
    id_plan_provided: bool = False

@dataclass(frozen=True)
class EligibleRequestOwnerItem:
    user_id: str
    full_name: str | None
    role: str
    unavailable_period: object | None

@dataclass(frozen=True)
class RequestFileItem:
    id: int
    path: str
    name: str

@dataclass(frozen=True)
class RequestHiddenFileItem(RequestFileItem):
    is_specification_source: bool | None
    can_delete: bool = False

@dataclass(frozen=True)
class RequestListItem:
    request_id: str
    description: str | None
    status: str
    status_label: str
    deadline_at: datetime
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None
    owner_user_id: str
    owner_full_name: str | None
    chosen_offer_id: int | None
    id_plan: int | None
    count_submitted: int
    count_deleted_alert: int
    count_accepted_total: int
    count_rejected_total: int
    unread_messages_count: int
    owner_warning: str | None = None
    files: list[RequestFileItem] = field(default_factory=list)

@dataclass(frozen=True)
class OpenRequestListItem:
    request_id: str
    description: str | None
    status: str
    status_label: str
    deadline_at: datetime
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None
    owner_user_id: str
    owner_full_name: str | None
    chosen_offer_id: int | None
    id_plan: int | None
    files: list[RequestFileItem] = field(default_factory=list)
    offers: list[OfferedRequestOfferItem] = field(default_factory=list)
    latest_offer_id: int | None = None
    latest_offer_status: str | None = None

@dataclass(frozen=True)
class OfferedRequestOfferItem:
    offer_id: int
    status: str
    unread_messages_count: int

@dataclass(frozen=True)
class OfferItem:
    offer_id: int
    contractor_user_id: str
    status: str
    status_label: str
    offer_amount: float | None
    created_at: datetime
    updated_at: datetime
    offer_workspace_url: str
    contractor_full_name: str | None
    contractor_phone: str | None
    contractor_mail: str | None
    contractor_company_name: str | None
    contractor_inn: str | None
    contractor_company_phone: str | None
    contractor_company_mail: str | None
    contractor_contact_phone: str | None
    contractor_contact_mail: str | None
    contractor_address: str | None = None
    contractor_note: str | None = None
    contractor_status: str | None = None
    files: list[RequestFileItem] = field(default_factory=list)
    unread_messages_count: int = 0

@dataclass(frozen=True)
class RequestDetailItem:
    request_id: str
    description: str | None
    status: str
    status_label: str
    initial_amount: float | None
    final_amount: float | None
    deadline_at: datetime
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None
    owner_user_id: str
    owner_full_name: str | None
    owner_phone: str | None
    owner_mail: str | None
    chosen_offer_id: int | None
    id_plan: int | None
    count_submitted: int
    count_deleted_alert: int
    count_accepted_total: int
    count_rejected_total: int
    unread_messages_count: int
    plan_name: str | None = None
    owner_warning: str | None = None
    files: list[RequestFileItem] = field(default_factory=list)
    offers: list[OfferItem] = field(default_factory=list)

@dataclass(frozen=True)
class DeletedAlertViewedResult:
    request_id: str
    count_deleted_alert: int
    updated_at: datetime

@dataclass(frozen=True)
class RequestEmailNotificationResult:
    request_id: str
    sent_to: list[str]
