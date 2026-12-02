from __future__ import annotations
from dataclasses import replace
from app.core.config import settings
from app.domain.authorization import has_permission
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.permissions import PermissionCodes
from app.domain.policies import CurrentUser, UserPolicy
from app.models.orm_models import User, UserStatusPeriod
from app.repositories.user_status_periods import UserStatusPeriodRepository
from app.repositories.users import UserRepository
from app.services.department_scope import DepartmentScopeService
from app.services.unit_hierarchy import HierarchyCounts, UnitHierarchyService
from app.domain.user_models import EconomistListItem, MeResult, RequestContractorListItem, RequestEconomistListItem, SubordinateProfileResult, UnavailabilityPeriodData, UserListItem
from app.services.user_rules import SUBORDINATE_PROFILE_ROLE_IDS, _hierarchy_rule_for_role, _is_descendant_user


class UserQueryService:
    def __init__(self, users: UserRepository, user_status_periods: UserStatusPeriodRepository):
        self._users = users
        self._user_status_periods = user_status_periods

    async def _is_descendant(self, *, manager_user_id: str, subordinate_user_id: str) -> bool:
        return await _is_descendant_user(
            self._users,
            ancestor_user_id=manager_user_id,
            target_user_id=subordinate_user_id,
        )

    async def resolve_hierarchy_subordinate_user_ids(
        self,
        *,
        current_user: CurrentUser,
    ) -> set[str] | None:
        if current_user.role_id not in {
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }:
            return None

        hierarchy = UnitHierarchyService(self._users)
        return set(await hierarchy.get_subordinate_user_ids(user_id=current_user.user_id))

    async def _resolve_internal_staff_scope_user_ids(
        self,
        *,
        current_user: CurrentUser,
    ) -> set[str]:
        visible_ids = await UnitHierarchyService(self._users).get_visible_user_ids(
            current_user=current_user,
        )
        if visible_ids is None:
            return set()
        return visible_ids

    async def _apply_hierarchy_counts(self, items: list[UserListItem]) -> list[UserListItem]:
        if not items:
            return items

        hierarchy = UnitHierarchyService(self._users)
        counts_by_user_id = await hierarchy.get_hierarchy_counts_by_user_ids(
            user_ids=[item.user_id for item in items],
        )
        result: list[UserListItem] = []
        for item in items:
            counts = counts_by_user_id.get(item.user_id, HierarchyCounts(0, 0, 0))
            result.append(
                replace(
                    item,
                    units_count=counts.units_count,
                    managers_count=counts.managers_count,
                    subordinates_count=counts.subordinates_count,
                )
            )
        return result

    async def _apply_email_verified(self, items: list[UserListItem]) -> list[UserListItem]:
        if not items:
            return items
        verified_by_user_id = await self._users.map_primary_email_verified(
            user_ids=[item.user_id for item in items],
        )
        return [
            replace(item, email_verified=verified_by_user_id.get(item.user_id, False))
            for item in items
        ]

    async def _ensure_accessible_subordinate(
        self,
        *,
        current_user: CurrentUser,
        subordinate: User,
    ) -> None:
        if subordinate.id_role not in SUBORDINATE_PROFILE_ROLE_IDS:
            raise Conflict("Профиль подчиненного доступен только для разрешенных ролей")

        if not UserPolicy.can_manage_subordinate_role(
            current_role_id=current_user.role_id,
            target_role_id=subordinate.id_role,
        ):
            raise Conflict("Профиль подчиненного доступен только для разрешенных ролей")

        if subordinate.id == current_user.user_id:
            raise Forbidden("Вы можете управлять данными только своих подчиненных")

        is_subordinate = await self._is_descendant(
            manager_user_id=current_user.user_id,
            subordinate_user_id=subordinate.id,
        )
        if not is_subordinate:
            raise Forbidden("Вы можете управлять данными только своих подчиненных")

    async def list_users(self, current_user: CurrentUser, role_id: int | None = None) -> list[UserListItem]:
        UserPolicy.ensure_can_list_users(current_user)

        if current_user.role_id in {
            settings.lead_economist_role_id,
            settings.project_manager_role_id,
            settings.economist_role_id,
        }:
            scoped_internal_role_ids = {
                settings.lead_economist_role_id,
                settings.economist_role_id,
                settings.operator_role_id,
            }
            allowed_role_ids = scoped_internal_role_ids if role_id is None else {role_id}
            if not allowed_role_ids.issubset(scoped_internal_role_ids):
                raise Forbidden("Руководитель проекта, ведущий экономист и экономист могут просматривать только сотрудников своего контура")

            rows = await self._users.list_by_role_ids_with_profiles_and_roles(
                role_ids=sorted(scoped_internal_role_ids),
            )
            visible_scope_ids = await self._resolve_internal_staff_scope_user_ids(current_user=current_user)
            items = [
                UserListItem(
                    user_id=user.id,
                    role_id=user.id_role,
                    id_parent=user.id_parent,
                    status=user.status,
                    full_name=profile.full_name if profile else None,
                    phone=profile.phone if profile else None,
                    mail=profile.mail if profile else None,
                )
                for user, profile, _ in rows
                if user.id in visible_scope_ids and user.id_role in allowed_role_ids
            ]
            return await self._apply_email_verified(await self._apply_hierarchy_counts(items))

        if current_user.role_id == settings.admin_role_id and role_id != settings.contractor_role_id:
            visible_scope_ids = await UnitHierarchyService(self._users).get_visible_user_ids(
                current_user=current_user,
            )
            rows = await self._users.list_users_with_profiles(role_id=role_id)
            items = [
                UserListItem(
                    user_id=user.id,
                    role_id=user.id_role,
                    id_parent=user.id_parent,
                    status=user.status,
                    full_name=profile.full_name if profile else None,
                    phone=profile.phone if profile else None,
                    mail=profile.mail if profile else None,
                )
                for user, profile in rows
                if (
                    visible_scope_ids is None or user.id in visible_scope_ids
                )
                and user.id_role not in {
                    settings.contractor_role_id,
                    settings.superadmin_role_id,
                }
            ]
            return await self._apply_email_verified(await self._apply_hierarchy_counts(items))

        if role_id == settings.contractor_role_id:
            rows = await self._users.list_contractors(contractor_role_id=settings.contractor_role_id)
            items = [
                UserListItem(
                    user_id=user.id,
                    role_id=user.id_role,
                    id_parent=user.id_parent,
                    status=user.status,
                    full_name=profile.full_name if profile else None,
                    phone=profile.phone if profile else None,
                    mail=profile.mail if profile else None,
                    is_manual=_legacy_user is None and legacy_account_id is None,
                    company_name=company.company_name if company else None,
                    inn=company.inn if company else None,
                    company_phone=company.phone if company else None,
                    company_mail=company.mail if company else None,
                    address=company.address if company else None,
                    note=company.note if company else None,
                )
                for user, profile, company, _legacy_user, legacy_account_id in rows
            ]
            return await self._apply_email_verified(items)

        rows = await self._users.list_users_with_profiles(role_id=role_id)
        items = [
            UserListItem(
                user_id=user.id,
                role_id=user.id_role,
                id_parent=user.id_parent,
                status=user.status,
                full_name=profile.full_name if profile else None,
                phone=profile.phone if profile else None,
                mail=profile.mail if profile else None,
            )
            for user, profile in rows
        ]
        return await self._apply_email_verified(await self._apply_hierarchy_counts(items))

    async def list_manager_candidates(
        self,
        current_user: CurrentUser,
        *,
        target_role_id: int,
        target_user_id: str | None = None,
    ) -> list[UserListItem]:
        if not (
            UserPolicy.can_register_user(current_user)
            or UserPolicy.can_update_user_manager(current_user)
        ):
            raise Forbidden("Недостаточно прав для просмотра кандидатов в руководители")

        if current_user.role_id == settings.lead_economist_role_id and target_role_id != settings.economist_role_id:
            raise Forbidden("Ведущий экономист может управлять только экономистами")
        if current_user.role_id == settings.economist_role_id and target_role_id != settings.economist_role_id:
            raise Forbidden("Экономист может управлять только экономистами")
        if current_user.role_id == settings.project_manager_role_id and target_role_id not in {
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }:
            raise Forbidden("Руководитель проекта может управлять только руководителями проекта, ведущими экономистами и экономистами")

        role_rule = _hierarchy_rule_for_role(role_id=target_role_id)
        if not role_rule.parent_allowed:
            return []

        hierarchy = UnitHierarchyService(self._users)
        rows = await self._users.list_by_role_ids_with_profiles_and_roles(
            role_ids=list(role_rule.allowed_parent_role_ids),
        )
        rows = [row for row in rows if row[0].status == "active"]

        visible_user_ids = await hierarchy.get_visible_user_ids(current_user=current_user)
        if visible_user_ids is not None:
            rows = [row for row in rows if row[0].id in visible_user_ids]

        if target_user_id is not None:
            unit_based_manager_ids = set(await hierarchy.get_manager_user_ids(user_id=target_user_id))
            if unit_based_manager_ids:
                rows = [row for row in rows if row[0].id in unit_based_manager_ids]
            rows = [row for row in rows if row[0].id != target_user_id]

        return [
            UserListItem(
                user_id=user.id,
                role_id=user.id_role,
                id_parent=user.id_parent,
                status=user.status,
                full_name=profile.full_name if profile else None,
                phone=profile.phone if profile else None,
                mail=profile.mail if profile else None,
            )
            for user, profile, _ in rows
        ]

    async def list_economists(self, current_user: CurrentUser) -> list[EconomistListItem]:
        UserPolicy.ensure_can_list_users(current_user)

        rows = await self._users.list_users_with_profiles(role_id=settings.economist_role_id)
        visible_scope_ids: set[str] | None = None
        if current_user.role_id in {
            settings.admin_role_id,
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }:
            visible_scope_ids = await self._resolve_internal_staff_scope_user_ids(current_user=current_user)
        return [
            EconomistListItem(
                user_id=user.id,
                status=user.status,
                full_name=profile.full_name if profile else None,
                phone=profile.phone if profile else None,
                mail=profile.mail if profile else None,
            )
            for user, profile in rows
            if visible_scope_ids is None or user.id in visible_scope_ids
        ]

    async def list_request_economists(self, current_user: CurrentUser) -> list[RequestEconomistListItem]:
        if not (
            current_user.role_id == settings.superadmin_role_id
            or current_user.role_id == settings.lead_economist_role_id
            or current_user.role_id == settings.project_manager_role_id
        ):
            raise Forbidden("Недостаточно прав для просмотра экономистов заявки")

        rows = await self._users.list_by_role_ids_with_profiles_and_roles(
            role_ids=[settings.lead_economist_role_id, settings.economist_role_id],
        )
        if current_user.role_id in {
            settings.lead_economist_role_id,
            settings.project_manager_role_id,
        }:
            hierarchy = UnitHierarchyService(self._users)
            if has_permission(current_user, PermissionCodes.DEPARTMENT_REQUESTS_ASSIGN):
                scoped_owner_ids = set(
                    await DepartmentScopeService(self._users).resolve_department_owner_ids_for_current_user(
                        current_user=current_user,
                    )
                )
            else:
                scoped_owner_ids = set(
                    await hierarchy.get_subordinate_user_ids(
                        user_id=current_user.user_id,
                    )
                )
                scoped_owner_ids.add(current_user.user_id)
            rows = [
                row for row in rows
                if row[0].id in scoped_owner_ids
            ]

        user_ids = [user.id for user, _, _ in rows]
        active_unavailability_by_user = await self._user_status_periods.list_active_for_users(user_ids=user_ids)

        return [
            RequestEconomistListItem(
                user_id=user.id,
                full_name=profile.full_name if profile else None,
                role=role.role,
                unavailable_period=self._period_to_data(active_unavailability_by_user[user.id]) if user.id in active_unavailability_by_user else None,
            )
            for user, profile, role in rows
        ]

    async def list_request_contractors(self, current_user: CurrentUser) -> list[RequestContractorListItem]:
        UserPolicy.ensure_can_create_request(current_user)

        rows = await self._users.list_contractors(contractor_role_id=settings.contractor_role_id)
        return [
            RequestContractorListItem(
                user_id=user.id,
                full_name=profile.full_name if profile else None,
                company_name=company.company_name if company else None,
                mail=profile.mail if profile else None,
                company_mail=company.mail if company else None,
            )
            for user, profile, company, _, _legacy_account_id in rows
            if user.status == "active"
        ]

    def _period_to_data(self, period: UserStatusPeriod) -> UnavailabilityPeriodData:
        return UnavailabilityPeriodData(
            id=period.id,
            status=period.status,
            started_at=period.started_at,
            ended_at=period.ended_at,
        )

    async def get_subordinate_profile(
        self,
        *,
        current_user: CurrentUser,
        subordinate_user_id: str,
    ) -> SubordinateProfileResult:
        UserPolicy.ensure_can_list_users(current_user)

        subordinate = await self._users.get_by_id(subordinate_user_id)
        if subordinate is None:
            raise NotFound("Пользователь не найден")

        await self._ensure_accessible_subordinate(
            current_user=current_user,
            subordinate=subordinate,
        )

        profile = None
        descendant_rows = await self._users.list_by_role_ids_with_profiles_and_roles(
            role_ids=list(SUBORDINATE_PROFILE_ROLE_IDS),
        )
        for user, user_profile, _ in descendant_rows:
            if user.id == subordinate_user_id:
                profile = user_profile
                break

        unavailable_period = await self._user_status_periods.get_active_for_user(user_id=subordinate_user_id)
        unavailable_periods = await self._user_status_periods.list_for_user(user_id=subordinate_user_id)

        return SubordinateProfileResult(
            user_id=subordinate.id,
            role_id=subordinate.id_role,
            id_parent=subordinate.id_parent,
            status=subordinate.status,
            full_name=profile.full_name if profile else None,
            phone=profile.phone if profile else None,
            mail=profile.mail if profile else None,
            unavailable_period=self._period_to_data(unavailable_period) if unavailable_period is not None else None,
            unavailable_periods=[self._period_to_data(period) for period in unavailable_periods],
        )

    async def _get_me_result(self, *, user_id: str) -> MeResult:
        row = await self._users.get_with_profile_and_company_contacts(user_id=user_id)
        if row is None:
            raise NotFound("Пользователь не найден")

        user, profile, company_contact = row
        unavailable_period = await self._user_status_periods.get_active_for_user(user_id=user_id)
        unavailable_periods = await self._user_status_periods.list_for_user(user_id=user_id)

        return MeResult(
            user_id=user.id,
            role_id=user.id_role,
            status=user.status,
            full_name=profile.full_name if profile else None,
            phone=profile.phone if profile else None,
            mail=profile.mail if profile else None,
            company_name=company_contact.company_name if company_contact else None,
            inn=company_contact.inn if company_contact else None,
            company_phone=company_contact.phone if company_contact else None,
            company_mail=company_contact.mail if company_contact else None,
            address=company_contact.address if company_contact else None,
            note=company_contact.note if company_contact else None,
            unavailable_period=self._period_to_data(unavailable_period) if unavailable_period is not None else None,
            unavailable_periods=[self._period_to_data(period) for period in unavailable_periods],
        )

    async def get_me(self, current_user: CurrentUser) -> MeResult:
        UserPolicy.ensure_can_manage_own_profile(current_user)
        return await self._get_me_result(user_id=current_user.user_id)

    async def get_me_for_review_onboarding(self, current_user: CurrentUser) -> MeResult:
        UserPolicy.ensure_can_manage_review_onboarding(current_user)
        return await self._get_me_result(user_id=current_user.user_id)
