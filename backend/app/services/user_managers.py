from __future__ import annotations
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.policies import CurrentUser, UserPolicy
from app.repositories.user_status_periods import UserStatusPeriodRepository
from app.repositories.users import UserRepository
from app.domain.user_models import UserManagerUpdateResult
from app.services.user_rules import _hierarchy_rule_for_role, _is_descendant_user, _manager_disallowed_error
from app.services.user_queries import UserQueryService


class UserManagerService:
    """Legacy service: updates users.id_parent. Business scope uses unit hierarchy."""

    def __init__(self, users: UserRepository):
        self._users = users

    async def update_manager(
        self,
        *,
        current_user: CurrentUser,
        user_id: str,
        manager_user_id: str | None,
    ) -> UserManagerUpdateResult:
        UserPolicy.ensure_can_update_user_manager(current_user)

        user = await self._users.get_by_id(user_id)
        if user is None:
            raise NotFound("Пользователь не найден")

        if not UserPolicy.can_manage_subordinate_role(
            current_role_id=current_user.role_id,
            target_role_id=user.id_role,
        ):
            raise Forbidden("Вы можете обновлять руководителя только для разрешенных ролей подчиненных")

        if user.id == current_user.user_id:
            raise Forbidden("Вы можете обновлять руководителя только своих подчиненных")

        is_subordinate = await _is_descendant_user(
            self._users,
            ancestor_user_id=current_user.user_id,
            target_user_id=user.id,
        )
        if not is_subordinate:
            raise Forbidden("Вы можете обновлять руководителя только своих подчиненных")

        role_rule = _hierarchy_rule_for_role(role_id=user.id_role)
        if not role_rule.parent_allowed:
            raise Conflict(_manager_disallowed_error(role_id=user.id_role))

        if manager_user_id is None:
            # legacy only: users.id_parent is not used for business access checks
            await self._users.update_parent(user, None)
            return UserManagerUpdateResult(user_id=user.id, manager_user_id=None)

        manager_user = await self._users.get_by_id(manager_user_id)
        if manager_user is None:
            raise NotFound("Руководитель не найден")
        if manager_user.id == user.id:
            raise Conflict("Пользователь не может быть руководителем самого себя")
        if manager_user.id_role not in role_rule.allowed_parent_role_ids:
            raise Conflict("Выбранная роль руководителя недопустима для этого пользователя")

        candidate_query = UserQueryService(
            self._users,
            UserStatusPeriodRepository(self._users._session),
        )
        allowed_manager_ids = {
            item.user_id
            for item in await candidate_query.list_manager_candidates(
                current_user=current_user,
                target_role_id=user.id_role,
                target_user_id=user.id,
            )
        }
        if manager_user.id not in allowed_manager_ids:
            raise Forbidden("Выбранный руководитель вне разрешенной зоны управления")

        # legacy only: users.id_parent is not used for business access checks
        await self._users.update_parent(user, manager_user.id)
        return UserManagerUpdateResult(user_id=user.id, manager_user_id=manager_user.id)
