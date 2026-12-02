from __future__ import annotations
from app.core.config import settings
from app.domain.contractor_validation import validate_optional_email
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.policies import CurrentUser, UserPolicy
from app.models.orm_models import Profile, User
from app.repositories.profiles import ProfileRepository
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.users import UserRepository
from app.services.unit_hierarchy import UnitHierarchyService
from app.services.user_rules import PLACEHOLDER_TEXT, ROLE_NAME_ADMIN, ROLE_NAME_ECONOMIST, ROLE_NAME_LEAD_ECONOMIST, ROLE_NAME_SUPERADMIN, _hierarchy_rule_for_role


class UserRegistrationService:
    def __init__(
        self,
        users: UserRepository,
        profiles: ProfileRepository,
        user_auth_accounts: UserAuthAccountRepository,
    ):
        self._users = users
        self._profiles = profiles
        self._user_auth_accounts = user_auth_accounts

    async def ensure_registration_role(self, current_user: CurrentUser, role_id: int) -> None:
        UserPolicy.ensure_can_register_user(current_user)
        UserPolicy.ensure_operator_assignment_allowed(current_user, role_id=role_id)
        target_role = await self._users.get_role_by_id(role_id)
        if target_role is None:
            raise Conflict("Роль недоступна для создания")
        if role_id == settings.contractor_role_id:
            raise Conflict("Контрагента нельзя создавать через регистрацию сотрудника")
        if current_user.role_id == settings.superadmin_role_id and role_id == settings.superadmin_role_id:
            raise Forbidden("Суперадминистратор не может создавать суперадминистраторов")
        if current_user.role_id == settings.lead_economist_role_id and role_id != settings.economist_role_id:
            raise Forbidden("Ведущий экономист может создавать только экономистов")
        current_role = await self._users.get_role_by_id(current_user.role_id)
        if current_role is None:
            raise Forbidden("Доступ запрещен")

        if current_role.role not in {
            ROLE_NAME_SUPERADMIN,
            ROLE_NAME_ADMIN,
            ROLE_NAME_LEAD_ECONOMIST,
        }:
            raise Forbidden("Доступ запрещен")

        if target_role.role == ROLE_NAME_SUPERADMIN:
            raise Forbidden("Суперадминистратор не может создавать суперадминистраторов")

        if current_role.role == ROLE_NAME_ADMIN and target_role.role not in {
            ROLE_NAME_ECONOMIST,
        }:
            raise Forbidden("Администратор может создавать только экономистов")

        if current_role.role == ROLE_NAME_LEAD_ECONOMIST and target_role.role != ROLE_NAME_ECONOMIST:
            raise Forbidden("Ведущий экономист может создавать только экономистов")

    async def register_user(
        self,
        current_user: CurrentUser,
        *,
        user_id: str,
        role_id: int,
        id_parent: str | None,
        full_name: str | None,
        phone: str | None,
        mail: str | None,
    ) -> User:
        await self.ensure_registration_role(current_user, role_id)
        role_rule = _hierarchy_rule_for_role(role_id=role_id)
        if not role_rule.parent_allowed:
            id_parent = None

        if id_parent is not None:
            if id_parent == user_id:
                raise Conflict("Пользователь не может быть руководителем самому себе")
            parent_user = await self._users.get_by_id(id_parent)
            if parent_user is None:
                raise NotFound("Руководитель не найден")
            if parent_user.id_role not in role_rule.allowed_parent_role_ids:
                raise Conflict("Выбранный пользователь не может быть руководителем для этой роли")

            visible_user_ids = await UnitHierarchyService(self._users).get_visible_user_ids(
                current_user=current_user,
            )
            if visible_user_ids is not None and id_parent not in visible_user_ids:
                raise Forbidden("Выбранный руководитель вне разрешенной зоны управления")
        if await self._users.exists(user_id):
            raise Conflict("Пользователь уже существует")

        normalized_full_name = (full_name or "").strip() or PLACEHOLDER_TEXT
        normalized_phone = (phone or "").strip() or PLACEHOLDER_TEXT
        normalized_mail = (mail or "").strip()
        if not normalized_mail and settings.email_enabled:
            raise Conflict("Для создания пользователя требуется email")
        try:
            normalized_mail = validate_optional_email(normalized_mail, allow_placeholder=False) if normalized_mail else PLACEHOLDER_TEXT
        except ValueError as exc:
            raise Conflict(str(exc)) from exc

        user = User(
            id=user_id,
            id_role=role_id,
            id_parent=id_parent,
            status="active",
        )

        await self._users.add(user)
        await self._profiles.add(
            Profile(
                id=user_id,
                full_name=normalized_full_name,
                phone=normalized_phone,
                mail=normalized_mail,
            )
        )
        return user
