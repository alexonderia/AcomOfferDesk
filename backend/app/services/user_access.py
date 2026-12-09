from dataclasses import dataclass

from app.core.config import settings
from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.permission_catalog import (
    IMPLEMENTATION_LABELS, PERMISSION_ASSIGNMENT_GUIDANCE, PERMISSION_DETAILS, PERMISSION_GROUPS, PERMISSION_LABELS,
    ImplementationStatus,
)
from app.domain.permissions import get_known_permissions
from app.domain.policies import UserPolicy
from app.infrastructure.iam_client import IamAccountPermissions
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.users import UserRepository
from app.services.iam_permission_grants import IamPermissionGrantsService
from app.services.unit_hierarchy import UnitHierarchyService


async def ensure_target_grants_read_access(
    *, users: UserRepository, current_user: CurrentUser, target_user_id: str, can_manage: bool,
) -> None:
    """Narrow legacy endpoints cannot be used to enumerate unrelated account grants."""
    UserPolicy.ensure_can_access_individual_grants(current_user)
    if target_user_id == current_user.user_id or can_manage:
        return
    UserPolicy.ensure_can_list_users(current_user)
    visible_ids = await UnitHierarchyService(users).get_visible_user_ids(current_user=current_user)
    if visible_ids is not None and target_user_id not in visible_ids:
        raise Forbidden("Пользователь находится вне доступной области")


@dataclass(frozen=True, slots=True)
class PermissionAccessState:
    code: str
    label: str
    group: str
    description: str
    web_note: str | None
    implementation_status: ImplementationStatus
    implementation_label: str
    scope_description: str
    conditions: str
    assignment_guidance: str
    enabled: bool
    granted_via_role: bool
    granted_individually: bool


@dataclass(frozen=True, slots=True)
class UserAccessState:
    user_id: str
    can_manage: bool
    accesses: tuple[PermissionAccessState, ...]
    token_refresh_required: bool
    warning: str | None


class UserAccessService:
    def __init__(
        self, *, users: UserRepository, user_auth_accounts: UserAuthAccountRepository,
        iam_permission_grants: IamPermissionGrantsService | None = None,
    ):
        self._users = users
        self._accounts = user_auth_accounts
        self._grants = iam_permission_grants or IamPermissionGrantsService()

    async def _resolve(self, current_user: CurrentUser, target_user_id: str, *, require_manage: bool = False):
        if not UserPolicy.can_configure_user_access(current_user):
            raise Forbidden("Конструктор доступов доступен только суперадминистратору")
        target = await self._users.get_by_id(target_user_id)
        if target is None:
            raise NotFound("Пользователь не найден")
        if target.id_role == settings.contractor_role_id:
            raise Conflict("У контрагентов нет доступа к приложению")
        if require_manage and not UserPolicy.can_manage_user_access(
            current_user, target_user_id=target.id, target_role_id=target.id_role,
        ):
            raise Forbidden("Изменение собственных индивидуальных доступов запрещено")
        account = await self._accounts.get_by_user_provider(
            user_id=target.id, provider="iam", include_inactive=False,
        )
        account_id = (account.external_subject_id or "").strip() if account else ""
        if account_id:
            await self._grants.verify_target_identity(account_id=account_id, user_id=target.id, role_id=target.id_role)
        return target, account_id

    @staticmethod
    def _state(*, user_id: str, can_manage: bool, permissions: IamAccountPermissions,
               changed: bool = False, warning: str | None = None) -> UserAccessState:
        return UserAccessState(
            user_id=user_id, can_manage=can_manage,
            accesses=tuple(
                PermissionAccessState(
                    code=code, label=PERMISSION_LABELS[code],
                    group=PERMISSION_GROUPS[code.split(".")[0]],
                    description=PERMISSION_DETAILS[code].operation,
                    web_note=PERMISSION_DETAILS[code].note,
                    implementation_status=PERMISSION_DETAILS[code].status,
                    implementation_label=IMPLEMENTATION_LABELS[PERMISSION_DETAILS[code].status],
                    scope_description=PERMISSION_DETAILS[code].scope,
                    conditions=PERMISSION_DETAILS[code].conditions,
                    assignment_guidance=PERMISSION_ASSIGNMENT_GUIDANCE[code],
                    enabled=code in permissions.effective_permissions,
                    granted_via_role=code in permissions.permissions_from_role,
                    granted_individually=code in permissions.individually_granted_permissions,
                ) for code in sorted(get_known_permissions())
            ),
            token_refresh_required=changed, warning=warning,
        )

    async def get_state(self, *, current_user: CurrentUser, target_user_id: str) -> UserAccessState:
        target, account_id = await self._resolve(current_user, target_user_id)
        permissions = await self._grants.get(account_id=account_id) if account_id else IamAccountPermissions(
            frozenset(), frozenset(), frozenset(),
        )
        return self._state(
            user_id=target.id,
            can_manage=bool(account_id) and UserPolicy.can_manage_user_access(
                current_user, target_user_id=target.id, target_role_id=target.id_role,
            ),
            permissions=permissions,
            warning=None if account_id else "У пользователя отсутствует активная привязка IAM. Сохранение недоступно.",
        )

    async def update_state(self, *, current_user: CurrentUser, target_user_id: str,
                           requested_permissions: list[str]) -> UserAccessState:
        target, account_id = await self._resolve(current_user, target_user_id, require_manage=True)
        if not account_id:
            raise Conflict("У пользователя отсутствует активная привязка IAM")
        requested = frozenset(requested_permissions)
        if not requested.issubset(get_known_permissions()):
            raise Conflict("Выбраны неизвестные доступы. Обновите конструктор и повторите сохранение.")
        result = await self._grants.replace_managed_grants(
            account_id=account_id, managed_permissions=get_known_permissions(),
            requested_permissions=requested,
        )
        return self._state(
            user_id=target.id, can_manage=True, permissions=result.permissions,
            changed=result.changed,
            warning="Права изменены. Пользователю нужно обновить сессию или войти заново." if result.changed else None,
        )
