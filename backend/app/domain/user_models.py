from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime


@dataclass(frozen=True)
class HierarchyRoleRule:
    parent_required: bool
    parent_allowed: bool
    allowed_parent_role_ids: frozenset[int]


@dataclass(frozen=True)
class UserListItem:
    user_id: str
    role_id: int
    id_parent: str | None
    status: str
    full_name: str | None
    phone: str | None
    mail: str | None
    email_verified: bool = False
    is_manual: bool = False
    company_name: str | None = None
    inn: str | None = None
    company_phone: str | None = None
    company_mail: str | None = None
    address: str | None = None
    note: str | None = None
    units_count: int = 0
    managers_count: int = 0
    subordinates_count: int = 0


@dataclass(frozen=True)
class EconomistListItem:
    user_id: str
    status: str
    full_name: str | None
    phone: str | None
    mail: str | None


@dataclass(frozen=True)
class RequestEconomistListItem:
    user_id: str
    full_name: str | None
    role: str
    unavailable_period: UnavailabilityPeriodData | None = None


@dataclass(frozen=True)
class RequestContractorListItem:
    user_id: str
    full_name: str | None
    company_name: str | None
    mail: str | None
    company_mail: str | None


@dataclass(frozen=True)
class UserStatusUpdateResult:
    user_id: str
    user_status: str


@dataclass(frozen=True)
class UnavailabilityPeriodData:
    id: int
    status: str
    started_at: datetime
    ended_at: datetime


@dataclass(frozen=True)
class MeResult:
    user_id: str
    role_id: int
    status: str
    full_name: str | None
    phone: str | None
    mail: str | None
    company_name: str | None = None
    inn: str | None = None
    company_phone: str | None = None
    company_mail: str | None = None
    address: str | None = None
    note: str | None = None
    unavailable_period: UnavailabilityPeriodData | None = None
    unavailable_periods: list[UnavailabilityPeriodData] = field(default_factory=list)


@dataclass(frozen=True)
class SubordinateProfileResult:
    user_id: str
    role_id: int
    id_parent: str | None
    status: str
    full_name: str | None
    phone: str | None
    mail: str | None
    unavailable_period: UnavailabilityPeriodData | None = None
    unavailable_periods: list[UnavailabilityPeriodData] = field(default_factory=list)


@dataclass(frozen=True)
class UserRoleUpdateResult:
    user_id: str
    role_id: int


@dataclass(frozen=True)
class UserManagerUpdateResult:
    user_id: str
    manager_user_id: str | None


@dataclass(frozen=True)
class ManualContractorUpdateInput:
    full_name: str | None = None
    phone: str | None = None
    mail: str | None = None
    company_name: str | None = None
    inn: str | None = None
    company_phone: str | None = None
    company_mail: str | None = None
    address: str | None = None
    note: str | None = None


@dataclass(frozen=True)
class ManualContractorCreateInput:
    company_name: str
    inn: str
    company_phone: str
    company_mail: str | None = None
    address: str | None = None
    note: str | None = None
    login: str | None = None
    existing_user_id: str | None = None


@dataclass(frozen=True)
class ManualContractorCreateResult:
    user_id: str
    created: bool
    company_name: str
    inn: str
    company_mail: str | None


@dataclass(frozen=True)
class ManualContractorDuplicateItem:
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
    status: str
    created_at: str | None
    updated_at: str | None
    can_select: bool | None = None
    disabled_reason: str | None = None
