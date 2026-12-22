from __future__ import annotations

import re
from calendar import monthrange
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from app.domain.amounts import validate_amount
from app.domain.exceptions import Conflict

MONTH_PERIOD_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def parse_month_period(value: str) -> tuple[date, date]:
    normalized = value.strip()
    if not MONTH_PERIOD_RE.match(normalized):
        raise Conflict("Period must be in YYYY-MM format")
    year = int(normalized[:4])
    month = int(normalized[5:7])
    period_start = date(year, month, 1)
    period_end = date(year, month, monthrange(year, month)[1])
    return period_start, period_end


def format_month_period(period_start: date) -> str:
    return period_start.strftime("%Y-%m")


def month_bounds_for_date(value: date) -> tuple[date, date]:
    month_start = date(value.year, value.month, 1)
    month_end = date(value.year, value.month, monthrange(value.year, value.month)[1])
    return month_start, month_end


def normalize_amount(value: Decimal | float | int | str) -> Decimal:
    decimal_value = validate_amount(value)
    return decimal_value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def normalize_plan_name(value: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise Conflict("Plan name is required")
    return normalized


def percent(value: Decimal, total: Decimal) -> Decimal:
    if total == 0:
        return Decimal("0.00")
    return ((value / total) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class PlanNodeActions:
    create_child_plan: bool
    create_subplan: bool
    delegate_plan: bool
    edit_plan: bool
    delete_child_plan: bool
    activate_plan: bool
    close_plan: bool
    view_plan: bool = True


@dataclass
class PlanTreeNode:
    plan_id: int
    plan_name: str
    id_parent_plan: int | None
    user_id: str
    user_name: str
    user_role: str
    parent_user_id_snapshot: str | None
    period_start: date
    period_end: date
    plan_amount: Decimal
    delegated_amount: Decimal
    personal_plan_amount: Decimal
    unallocated_amount: Decimal
    fact_amount_self: Decimal
    fact_amount_subtree: Decimal
    period_fact_amount: Decimal
    period_progress_percent: Decimal
    in_progress_requests_count: int
    remaining_amount: Decimal
    progress_percent: Decimal
    available_actions: PlanNodeActions
    children: list["PlanTreeNode"] = field(default_factory=list)


@dataclass(frozen=True)
class PlanDashboardSummary:
    total_plan_amount: Decimal
    total_fact_amount: Decimal
    total_period_fact_amount: Decimal
    total_remaining_amount: Decimal
    total_progress_percent: Decimal
    total_period_progress_percent: Decimal


@dataclass(frozen=True)
class PlanDashboardData:
    period: str
    period_start: date
    period_end: date
    can_create_root_plan: bool
    root_plan_exists: bool
    summary: PlanDashboardSummary
    request_stats: "PlanRequestStats"
    tree: PlanTreeNode | None
    trees: list[PlanTreeNode] = field(default_factory=list)


@dataclass(frozen=True)
class PlanDelegateCandidate:
    user_id: str
    full_name: str | None
    role_name: str
    has_plan_for_period: bool
    existing_plan_id: int | None


@dataclass(frozen=True)
class PlanOption:
    plan_id: int
    plan_name: str
    user_id: str
    user_name: str
    user_role: str
    period_start: date
    period_end: date
    is_closed: bool


@dataclass(frozen=True)
class PlanRequestStats:
    total_requests: int
    distributed_requests: int
    unallocated_requests: int
    request_fact_amount: Decimal
    unallocated_amount: Decimal
    completion_percent: Decimal
