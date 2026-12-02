from __future__ import annotations
from app.core.config import settings
from app.domain.authorization import has_permission
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.permissions import PermissionCodes
from app.domain.policies import CurrentUser, UserPolicy
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.units import UnitRepository
from app.repositories.users import UserRepository
from app.services.contractor_units import ContractorUnitService
from app.domain.user_models import UserRoleUpdateResult
from app.services.user_rules import _hierarchy_rule_for_role, _is_descendant_user, _role_update_options_for_user


class UserRoleService:
    def __init__(
        self,
        users: UserRepository,
        user_auth_accounts: UserAuthAccountRepository,
        units: UnitRepository | None = None,
    ):
        self._users = users
        self._user_auth_accounts = user_auth_accounts
        self._units = units

    async def _ensure_target_root_scope(
        self,
        *,
        current_user: CurrentUser,
        target_user_id: str,
    ) -> None:
        """Role permissions are never a substitute for organizational scope."""
        if current_user.role_id == settings.superadmin_role_id or self._units is None:
            return
        scope = ContractorUnitService(users=self._users, units=self._units)
        actor_root_ids = await scope.list_effective_root_unit_ids_for_user(user_id=current_user.user_id)
        target_root_ids = await scope.list_effective_root_unit_ids_for_user(user_id=target_user_id)
        if not actor_root_ids or not target_root_ids or not (actor_root_ids & target_root_ids):
            raise Forbidden("Пользователь находится вне разрешенной зоны управления")

    async def update_role(
        self,
        *,
        current_user: CurrentUser,
        user_id: str,
        role_id: int,
    ) -> UserRoleUpdateResult:
        UserPolicy.ensure_can_update_user_role(current_user)
        UserPolicy.ensure_operator_assignment_allowed(current_user, role_id=role_id)

        user = await self._users.get_by_id(user_id)
        if user is None:
            raise NotFound("Пользователь не найден")

        if user.id_role == settings.superadmin_role_id:
            raise Forbidden("Роль суперадминистратора нельзя изменить")

        allowed_role_ids = _role_update_options_for_user(current_user)
        if role_id not in allowed_role_ids:
            raise Forbidden("Выбранная роль недоступна для назначения")

        changing_kind = (user.id_role == settings.contractor_role_id) != (role_id == settings.contractor_role_id)
        if changing_kind and current_user.role_id != settings.superadmin_role_id:
            raise Forbidden("Преобразование сотрудника и контрагента доступно только суперадминистратору")
        if changing_kind and role_id == settings.contractor_role_id:
            has_requests = getattr(self._users, "has_owned_requests", None)
            if callable(has_requests) and await has_requests(user_id=user.id):
                raise Conflict("Перед преобразованием назначьте другого ответственного за заявки сотрудника")
            parents = dict(await self._users.list_active_units())
            if any(member_user == user.id and parents.get(unit_id) is not None for member_user, unit_id in await self._users.list_active_unit_memberships()):
                raise Conflict("Перед преобразованием в контрагента оставьте только привязки к корневым подразделениям")
        if changing_kind and user.id_role == settings.contractor_role_id:
            has_offers = getattr(self._users, "has_contractor_offers", None)
            if callable(has_offers) and await has_offers(user_id=user.id):
                raise Conflict("У контрагента есть коммерческие предложения. Преобразование нарушит их связи")

        await self._ensure_target_root_scope(
            current_user=current_user,
            target_user_id=user.id,
        )

        has_role_update_any = has_permission(current_user, PermissionCodes.USERS_ROLE_UPDATE_ANY)
        if not has_role_update_any and has_permission(current_user, PermissionCodes.USERS_ROLE_UPDATE_ECONOMY):
            if user.id == current_user.user_id:
                raise Forbidden("Вы можете обновлять роль только своих подчиненных")
            if not UserPolicy.can_manage_subordinate_role(
                current_role_id=current_user.role_id,
                target_role_id=user.id_role,
            ):
                raise Forbidden("Вы можете обновлять роль только для разрешенных ролей подчиненных")
            is_subordinate = await _is_descendant_user(
                self._users,
                ancestor_user_id=current_user.user_id,
                target_user_id=user.id,
            )
            if not is_subordinate:
                raise Forbidden("Вы можете обновлять роль только своих подчиненных")

        role_rule = _hierarchy_rule_for_role(role_id=role_id)
        if not role_rule.parent_allowed:
            await self._users.update_parent(user, None)
        elif user.id_parent is not None:
            manager_user = await self._users.get_by_id(user.id_parent)
            if manager_user is None:
                raise Conflict("Текущий руководитель пользователя не найден")
            if manager_user.id_role not in role_rule.allowed_parent_role_ids:
                raise Conflict("Текущий руководитель несовместим с выбранной ролью")

        await self._users.update_role(user, role_id)

        return UserRoleUpdateResult(user_id=user.id, role_id=user.id_role)
