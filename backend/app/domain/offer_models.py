from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from app.domain.request_models import RequestFileItem


@dataclass(frozen=True)
class ContractorInfo:
    user_id: str
    full_name: str | None
    phone: str | None
    mail: str | None
    company_name: str | None
    inn: str | None
    company_phone: str | None
    company_mail: str | None
    address: str | None
    note: str | None
    status: str | None = None


@dataclass(frozen=True)
class OfferWorkspaceRequest:
    request_id: str
    description: str | None
    status: str
    status_label: str
    initial_amount: float | None
    final_amount: float | None
    deadline_at: datetime
    owner_user_id: str
    owner_full_name: str | None
    owner_phone: str | None
    owner_mail: str | None
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None
    files: list[RequestFileItem] = field(default_factory=list)


@dataclass(frozen=True)
class OfferWorkspaceOffer:
    offer_id: int
    owner_user_id: str | None
    status: str
    status_label: str
    offer_amount: float | None
    created_at: datetime
    updated_at: datetime
    files: list[RequestFileItem] = field(default_factory=list)


@dataclass(frozen=True)
class OfferWorkspace:
    request: OfferWorkspaceRequest
    offer: OfferWorkspaceOffer
    offers: list[OfferWorkspaceOffer]
    contractor: ContractorInfo | None


@dataclass(frozen=True)
class ManualContractorCreateInput:
    company_name: str
    inn: str
    company_phone: str
    company_mail: str | None
    address: str | None
    note: str | None = None


@dataclass(frozen=True)
class ManualOfferCreateResult:
    offer_id: int
    request_id: str
    contractor_user_id: str
    contractor_created: bool


@dataclass(frozen=True)
class ManualOfferEligibleContractor:
    user_id: str
    full_name: str | None
    company_name: str | None
    mail: str | None
    company_mail: str | None
    can_select: bool
    disabled_reason: str | None
