from __future__ import annotations

from dataclasses import dataclass

from app.core.config import settings
from app.domain.auth_context import CurrentUser
from app.domain.department_delegations import (
    DEPARTMENT_DELEGATIONS,
    DEPARTMENT_DELEGATION_ROLE_TO_PERMISSION,
    get_department_delegation_role_codes,
    get_department_permission_codes,
)
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.infrastructure.iam_client import IamAccountPermissions
from app.repositories.profiles import ProfileRepository
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.users import UserRepository
from app.services.department_scope import DepartmentScopeService
from app.services.iam_permission_grants import IamPermissionGrantsService
from app.domain.policies import UserPolicy
from app.services.user_access import ensure_target_grants_read_access


@dataclass(frozen=True, slots=True)
class DepartmentDelegationAccessState:
    code: str
    permission_code: str
    group: str
    label: str
    enabled: bool
    granted_via_role: bool
    granted_individually: bool


@dataclass(frozen=True, slots=True)
class DepartmentDelegationUserState:
    user_id: str
    role_id: int
    full_name: str | None
    can_manage: bool
    accesses: tuple[DepartmentDelegationAccessState, ...]
    token_refresh_required: bool
    warning: str | None


class UserDepartmentDelegationsService:
    def __init__(
        self,
        *,
        users: UserRepository,
        profiles: ProfileRepository,
        user_auth_accounts: UserAuthAccountRepository,
        iam_permission_grants: IamPermissionGrantsService | None = None,
    ) -> None:
        self._users = users
        self._profiles = profiles
        self._user_auth_accounts = user_auth_accounts
        self._iam_permission_grants = iam_permission_grants or IamPermissionGrantsService()
        self._department_scope = DepartmentScopeService(users)

    async def get_state(
        self,
        *,
        current_user: CurrentUser,
        target_user_id: str,
    ) -> DepartmentDelegationUserState:
        UserPolicy.ensure_can_access_individual_grants(current_user)
        target_user = await self._users.get_by_id(target_user_id)
        if target_user is None:
            raise NotFound("Пользователь не найден")

        can_manage = await self._resolve_can_manage_target(
            current_user=current_user,
            target_user_id=target_user.id,
        )
        await ensure_target_grants_read_access(users=self._users, current_user=current_user, target_user_id=target_user.id, can_manage=can_manage)
        iam_account_id = await self._get_iam_account_id_for_user(user_id=target_user.id)

        permissions = IamAccountPermissions(frozenset(), frozenset(), frozenset())
        warning: str | None = None
        if iam_account_id is None:
            warning = "У пользователя отсутствует активная привязка IAM"
        else:
            await self._iam_permission_grants.verify_target_identity(account_id=iam_account_id, user_id=target_user.id, role_id=target_user.id_role)
            permissions = await self._iam_permission_grants.get(
                account_id=iam_account_id,
            )

        profile = await self._profiles.get_by_id(target_user.id)
        return DepartmentDelegationUserState(
            user_id=target_user.id,
            role_id=target_user.id_role,
            full_name=profile.full_name if profile is not None else None,
            can_manage=can_manage,
            accesses=self._build_accesses(permissions=permissions),
            token_refresh_required=False,
            warning=warning,
        )

    async def update_state(
        self,
        *,
        current_user: CurrentUser,
        target_user_id: str,
        requested_access_codes: list[str],
    ) -> DepartmentDelegationUserState:
        UserPolicy.ensure_can_access_individual_grants(current_user)
        target_user = await self._users.get_by_id(target_user_id)
        if target_user is None:
            raise NotFound("Пользователь не найден")

        can_manage = await self._resolve_can_manage_target(
            current_user=current_user,
            target_user_id=target_user.id,
        )
        if not can_manage:
            raise Forbidden("Недостаточно прав для изменения доступов подразделения")

        iam_account_id = await self._get_iam_account_id_for_user(user_id=target_user.id)
        if iam_account_id is None:
            raise Conflict("У пользователя отсутствует активная привязка IAM")

        await self._iam_permission_grants.verify_target_identity(account_id=iam_account_id, user_id=target_user.id, role_id=target_user.id_role)
        normalized_requested = self._normalize_requested_codes(requested_access_codes)
        requested_permissions = frozenset(
            DEPARTMENT_DELEGATION_ROLE_TO_PERMISSION[role_code]
            for role_code in normalized_requested
        )
        sync_result = await self._iam_permission_grants.replace_managed_grants(
            account_id=iam_account_id,
            managed_permissions=get_department_permission_codes(),
            requested_permissions=requested_permissions,
        )
        profile = await self._profiles.get_by_id(target_user.id)
        return DepartmentDelegationUserState(
            user_id=target_user.id,
            role_id=target_user.id_role,
            full_name=profile.full_name if profile is not None else None,
            can_manage=can_manage,
            accesses=self._build_accesses(permissions=sync_result.permissions),
            token_refresh_required=sync_result.changed,
            warning=(
                "Дополнительные доступы изменены. Новые права появятся после обновления сессии."
                if sync_result.changed
                else None
            ),
        )

    async def _resolve_can_manage_target(
        self,
        *,
        current_user: CurrentUser,
        target_user_id: str,
    ) -> bool:
        if current_user.user_id == target_user_id:
            return False

        if current_user.role_id in {settings.superadmin_role_id, settings.admin_role_id}:
            return True

        if current_user.role_id != settings.project_manager_role_id:
            return False

        return await self._department_scope.is_user_in_current_user_department(
            current_user=current_user,
            target_user_id=target_user_id,
        )

    async def _get_iam_account_id_for_user(self, *, user_id: str) -> str | None:
        account = await self._user_auth_accounts.get_by_user_provider(
            user_id=user_id,
            provider="iam",
            include_inactive=False,
        )
        if account is None:
            return None
        normalized_subject = (account.external_subject_id or "").strip()
        return normalized_subject or None

    def _normalize_requested_codes(self, access_codes: list[str]) -> set[str]:
        allowed_codes = get_department_delegation_role_codes()
        normalized = {
            code.strip()
            for code in access_codes
            if isinstance(code, str) and code.strip()
        }
        unknown = sorted(normalized - allowed_codes)
        if unknown:
            raise Conflict("Выбраны неизвестные доступы. Обновите страницу и повторите сохранение.")
        return normalized

    def _build_accesses(
        self,
        *,
        permissions: IamAccountPermissions,
    ) -> tuple[DepartmentDelegationAccessState, ...]:
        return tuple(
            DepartmentDelegationAccessState(
                code=definition.role_code,
                permission_code=definition.permission_code,
                group=definition.group,
                label=definition.label,
                enabled=definition.permission_code in permissions.effective_permissions,
                granted_via_role=(
                    definition.permission_code in permissions.permissions_from_role
                ),
                granted_individually=(
                    definition.permission_code
                    in permissions.individually_granted_permissions
                ),
            )
            for definition in DEPARTMENT_DELEGATIONS
        )
