from __future__ import annotations
from app.domain.user_models import (
    EconomistListItem,
    HierarchyRoleRule,
    ManualContractorCreateInput,
    ManualContractorCreateResult,
    ManualContractorDuplicateItem,
    ManualContractorUpdateInput,
    MeResult,
    RequestContractorListItem,
    RequestEconomistListItem,
    SubordinateProfileResult,
    UnavailabilityPeriodData,
    UserListItem,
    UserManagerUpdateResult,
    UserRoleUpdateResult,
    UserStatusUpdateResult,
)
import re
from datetime import datetime, timezone
from app.core.config import settings
from app.domain.authorization import has_permission
from app.domain.permissions import PermissionCodes
from app.domain.policies import CurrentUser
from app.repositories.users import UserRepository
from app.services.unit_hierarchy import UnitHierarchyService


ROLE_NAME_SUPERADMIN = "Суперадмин"


ROLE_NAME_ADMIN = "Администратор"


ROLE_NAME_PROJECT_MANAGER = "Руководитель проекта"


ROLE_NAME_LEAD_ECONOMIST = "Ведущий экономист"


ROLE_NAME_ECONOMIST = "Экономист"


ROLE_NAME_OPERATOR = "Оператор"


ROLE_NAME_CONTRACTOR = "Контрагент"


ROLE_NAME_SECURITY_OFFICER = "Служба безопасности"


PLACEHOLDER_TEXT = "Не указано"


SUBORDINATE_PROFILE_ROLE_IDS = {
    settings.lead_economist_role_id,
    settings.economist_role_id,
    settings.operator_role_id,
}


_LOGIN_CLEANUP_PATTERN = re.compile(r"[^a-z0-9_]+")


_LOGIN_COLLAPSE_PATTERN = re.compile(r"_+")


_CYRILLIC_TO_LATIN = {
    "а": "a",
    "б": "b",
    "в": "v",
    "г": "g",
    "д": "d",
    "е": "e",
    "ё": "e",
    "ж": "zh",
    "з": "z",
    "и": "i",
    "й": "y",
    "к": "k",
    "л": "l",
    "м": "m",
    "н": "n",
    "о": "o",
    "п": "p",
    "р": "r",
    "с": "s",
    "т": "t",
    "у": "u",
    "ф": "f",
    "х": "h",
    "ц": "ts",
    "ч": "ch",
    "ш": "sh",
    "щ": "sch",
    "ъ": "",
    "ы": "y",
    "ь": "",
    "э": "e",
    "ю": "yu",
    "я": "ya",
}


def _normalize_db_timestamp(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


async def _is_descendant_user(
    users: UserRepository,
    *,
    ancestor_user_id: str,
    target_user_id: str,
) -> bool:
    return await UnitHierarchyService(users).is_manager_of(
        manager_user_id=ancestor_user_id,
        subordinate_user_id=target_user_id,
    )


def _role_update_options_for_user(current_user: CurrentUser) -> set[int]:
    if current_user.role_id == settings.superadmin_role_id and has_permission(
        current_user, PermissionCodes.USERS_ROLE_UPDATE_ANY
    ):
        return {
            settings.admin_role_id,
            settings.contractor_role_id,
            settings.security_officer_role_id,
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
            settings.operator_role_id,
        }
    if current_user.role_id == settings.admin_role_id and has_permission(
        current_user, PermissionCodes.USERS_ROLE_UPDATE_ANY
    ):
        # Contractor onboarding is a separate flow; Admin may only assign Economist.
        return {settings.economist_role_id}
    if not has_permission(current_user, PermissionCodes.USERS_ROLE_UPDATE_ECONOMY):
        return set()
    if current_user.role_id == settings.project_manager_role_id:
        return {
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }
    if current_user.role_id == settings.lead_economist_role_id:
        return {settings.economist_role_id}
    return set()


def _hierarchy_rule_for_role(*, role_id: int) -> HierarchyRoleRule:
    if role_id == settings.project_manager_role_id:
        return HierarchyRoleRule(
            parent_required=False,
            parent_allowed=True,
            allowed_parent_role_ids=frozenset({settings.project_manager_role_id}),
        )
    if role_id == settings.lead_economist_role_id:
        return HierarchyRoleRule(
            parent_required=True,
            parent_allowed=True,
            allowed_parent_role_ids=frozenset(
                {
                    settings.project_manager_role_id,
                    settings.lead_economist_role_id,
                }
            ),
        )
    if role_id == settings.economist_role_id:
        return HierarchyRoleRule(
            parent_required=True,
            parent_allowed=True,
            allowed_parent_role_ids=frozenset(
                {
                    settings.lead_economist_role_id,
                    settings.economist_role_id,
                }
            ),
        )
    return HierarchyRoleRule(
        parent_required=False,
        parent_allowed=False,
        allowed_parent_role_ids=frozenset(),
    )


def _role_name_by_id(*, role_id: int) -> str:
    if role_id == settings.project_manager_role_id:
        return ROLE_NAME_PROJECT_MANAGER
    if role_id == settings.lead_economist_role_id:
        return ROLE_NAME_LEAD_ECONOMIST
    if role_id == settings.economist_role_id:
        return ROLE_NAME_ECONOMIST
    if role_id == settings.operator_role_id:
        return ROLE_NAME_OPERATOR
    if role_id == settings.contractor_role_id:
        return ROLE_NAME_CONTRACTOR
    if role_id == settings.security_officer_role_id:
        return ROLE_NAME_SECURITY_OFFICER
    if role_id == settings.admin_role_id:
        return ROLE_NAME_ADMIN
    if role_id == settings.superadmin_role_id:
        return ROLE_NAME_SUPERADMIN
    return "Неизвестная роль"


def _manager_required_error(*, role_id: int) -> str:
    role_name = _role_name_by_id(role_id=role_id)
    return f"Для роли «{role_name}» необходимо указать руководителя"


def _manager_disallowed_error(*, role_id: int) -> str:
    role_name = _role_name_by_id(role_id=role_id)
    return f"Для роли «{role_name}» руководитель не используется"


def _normalize_notification_email(value: str | None) -> str | None:
    normalized = (value or "").strip()
    if not normalized:
        return None
    if normalized.lower() in {PLACEHOLDER_TEXT.lower(), "none", "null"}:
        return None
    return normalized
