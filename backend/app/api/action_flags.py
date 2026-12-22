from __future__ import annotations

from dataclasses import dataclass

from app.core.config import settings
from app.domain.auth_context import CurrentUser
from app.domain.authorization import has_permission
from app.domain.exceptions import NotFound
from app.domain.permissions import PermissionCodes
from app.domain.policies import OfferPolicy, RequestPolicy, UserPolicy
from app.repositories.offers import OfferRepository
from app.repositories.requests import RequestRepository
from app.repositories.users import UserRepository
from app.services.department_scope import DepartmentScopeService
from app.services.staff_access_scope import StaffAccessScopeService
from app.schemas.actions import OfferActionsSchema, RequestActionsSchema, UserActionsSchema

ECONOMY_ROLE_IDS = {
    settings.project_manager_role_id,
    settings.lead_economist_role_id,
    settings.economist_role_id,
    settings.operator_role_id,
}

SUBORDINATE_PROFILE_ROLE_IDS = {
    settings.lead_economist_role_id,
    settings.economist_role_id,
    settings.operator_role_id,
}


def serialize_permissions(current_user: CurrentUser) -> list[str]:
    return sorted(current_user.permissions)


def _can_manage_subordinate_target(current_user: CurrentUser, *, target_role_id: int) -> bool:
    if current_user.role_id == settings.superadmin_role_id:
        return target_role_id in SUBORDINATE_PROFILE_ROLE_IDS
    if current_user.role_id == settings.project_manager_role_id:
        return target_role_id in {
            settings.lead_economist_role_id,
            settings.economist_role_id,
            settings.operator_role_id,
        }
    if current_user.role_id in {settings.lead_economist_role_id, settings.economist_role_id}:
        return target_role_id in {
            settings.economist_role_id,
            settings.operator_role_id,
        }
    return False


class RequestActionBuilder:
    @staticmethod
    def build(
        current_user: CurrentUser,
        *,
        owner_user_id: str,
        status: str,
        can_manage_in_scope: bool,
        can_update_status_in_scope: bool = False,
        can_change_owner_in_scope: bool | None = None,
        can_create_offer: bool = False,
        deleted_alert_count: int | None = None,
    ) -> RequestActionsSchema:
        can_edit = RequestPolicy.can_edit(current_user, request_owner_user_id=owner_user_id)
        can_edit_owned_unassigned = RequestPolicy.can_edit_owned_unassigned(
            current_user,
            request_owner_user_id=owner_user_id,
        )
        can_edit_in_scope = can_edit_owned_unassigned and can_manage_in_scope
        if can_change_owner_in_scope is None:
            can_change_owner_in_scope = (
                RequestPolicy.can_change_owner(current_user, request_owner_user_id=owner_user_id)
                and can_manage_in_scope
            )
        return RequestActionsSchema(
            can_view_details=(
                UserPolicy.can_view_requests(current_user)
                or has_permission(current_user, PermissionCodes.DEPARTMENT_REQUESTS_READ)
            ),
            can_view_amounts=UserPolicy.can_view_request_amounts(current_user),
            can_edit=can_edit_in_scope,
            can_update_status=can_update_status_in_scope,
            can_change_owner=bool(can_change_owner_in_scope),
            can_upload_files=has_permission(current_user, PermissionCodes.REQUESTS_FILES_UPLOAD) and can_edit_in_scope,
            can_delete_files=has_permission(current_user, PermissionCodes.REQUESTS_FILES_DELETE) and can_edit_in_scope,
            can_send_email_notifications=(
                has_permission(current_user, PermissionCodes.REQUESTS_EMAIL_NOTIFICATIONS_SEND)
                and can_edit_in_scope
                and status == "open"
            ),
            can_mark_deleted_alert_viewed=(
                has_permission(current_user, PermissionCodes.REQUESTS_DELETED_ALERTS_MARK_VIEWED)
                and can_edit_in_scope
                and (deleted_alert_count is None or deleted_alert_count > 0)
            ),
            can_create_offer=can_create_offer,
        )


class OfferActionBuilder:
    @staticmethod
    def build(
        current_user: CurrentUser,
        *,
        offer_owner_user_id: str | None,
        request_owner_user_id: str,
        contractor_user_id: str | None,
        offer_status: str,
        can_manage_in_scope: bool,
        request_status: str | None = None,
        has_other_accepted_offer: bool = False,
        has_department_offer_update_scope: bool = False,
        can_accept_in_scope: bool | None = None,
        can_reject_in_scope: bool | None = None,
        contractor_status: str | None = None,
    ) -> OfferActionsSchema:
        can_manage_request_offer = (
            RequestPolicy.can_edit(
                current_user,
                request_owner_user_id=request_owner_user_id,
            )
            and can_manage_in_scope
        )
        can_manage_offer = OfferPolicy.can_manage_offer(
            current_user,
            offer_owner_user_id=offer_owner_user_id,
            request_owner_user_id=request_owner_user_id,
        )
        has_offer_update_permission = has_permission(current_user, PermissionCodes.OFFERS_UPDATE)
        can_manage_offer_in_effective_scope = can_manage_offer and can_manage_in_scope
        can_upload_files_by_permission = (
            has_offer_update_permission
            and has_permission(current_user, PermissionCodes.OFFERS_DETAILS_UPDATE)
            and can_manage_offer_in_effective_scope
        )
        can_delete_files_by_permission = (
            has_offer_update_permission
            and has_permission(current_user, PermissionCodes.OFFERS_DETAILS_UPDATE)
            and can_manage_offer_in_effective_scope
        )
        can_update_status = has_permission(current_user, PermissionCodes.OFFERS_STATUS_UPDATE)
        has_custom_accept_scope = can_accept_in_scope is not None
        has_custom_reject_scope = can_reject_in_scope is not None
        if can_accept_in_scope is None:
            can_accept_in_scope = can_manage_request_offer
        if can_reject_in_scope is None:
            can_reject_in_scope = can_manage_request_offer
        can_mutate_offer = request_status not in {"closed", "cancelled"} and offer_status != "deleted"
        return OfferActionsSchema(
            can_view_emails=OfferPolicy.can_access_offer_workspace(current_user, offer_owner_user_id=offer_owner_user_id),
            can_assign_contractor=(contractor_user_id is None and can_mutate_offer
                and OfferPolicy.can_assign_contractor(current_user, request_owner_user_id=request_owner_user_id)),
            can_open_workspace=OfferPolicy.can_access_offer_workspace(
                current_user,
                offer_owner_user_id=offer_owner_user_id,
            ),
            can_view_contractor_info=contractor_user_id is not None and OfferPolicy.can_view_contractor_info(
                current_user,
                contractor_user_id=contractor_user_id,
            ),
            can_edit_amount=(
                (
                    has_offer_update_permission
                    and
                    has_permission(current_user, PermissionCodes.OFFERS_AMOUNT_UPDATE)
                    and can_manage_offer_in_effective_scope
                )
                or (
                    has_department_offer_update_scope
                )
            )
            and can_mutate_offer,
            can_accept=(
                can_accept_in_scope
                and contractor_user_id is not None
                and contractor_status == "active"
                and offer_status != "accepted"
                and not has_other_accepted_offer
                and (True if has_custom_accept_scope else can_update_status)
                and can_mutate_offer
            ),
            can_reject=(
                can_reject_in_scope
                and offer_status != "rejected"
                and (True if has_custom_reject_scope else can_update_status)
                and can_mutate_offer
            ),
            can_delete=(
                can_update_status
                and offer_status != "deleted"
                and can_manage_request_offer
                and can_mutate_offer
            ),
            can_upload_files=(
                can_upload_files_by_permission or has_department_offer_update_scope
            ) and can_mutate_offer,
            can_delete_files=(
                can_delete_files_by_permission or has_department_offer_update_scope
            ) and can_mutate_offer,
        )


class UserActionBuilder:
    @staticmethod
    def _requires_hierarchy_management(current_user: CurrentUser) -> bool:
        return current_user.role_id in {
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }

    @staticmethod
    def build_list_item(
        current_user: CurrentUser,
        *,
        target_user_id: str,
        target_role_id: int,
        is_hierarchy_subordinate: bool | None = None,
        is_in_password_reset_scope: bool = False,
    ) -> UserActionsSchema:
        can_manage_subordinate_target = _can_manage_subordinate_target(
            current_user,
            target_role_id=target_role_id,
        ) and target_user_id != current_user.user_id
        can_update_manager_target_role = target_role_id in {
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }
        has_role_update_any = has_permission(current_user, PermissionCodes.USERS_ROLE_UPDATE_ANY)
        has_role_update_economy = has_permission(current_user, PermissionCodes.USERS_ROLE_UPDATE_ECONOMY)
        can_manage_subordinate_role = (
            target_user_id != current_user.user_id
            and UserPolicy.can_manage_subordinate_role(
                current_role_id=current_user.role_id,
                target_role_id=target_role_id,
            )
        )
        can_update_role = False
        if has_role_update_any and target_role_id != settings.superadmin_role_id:
            can_update_role = True
        elif has_role_update_economy:
            can_update_role = (
                current_user.role_id in {settings.project_manager_role_id, settings.lead_economist_role_id}
                and target_role_id in ECONOMY_ROLE_IDS
                and can_manage_subordinate_role
            )
        if target_role_id == settings.contractor_role_id and current_user.role_id != settings.superadmin_role_id:
            can_update_role = False
        can_update_status = (
            UserPolicy.can_update_contractor_profile_status(current_user)
            if target_role_id == settings.contractor_role_id
            else UserPolicy.can_update_user_status(current_user)
        )
        if (
            target_role_id != settings.contractor_role_id
            and current_user.role_id in {
                settings.project_manager_role_id,
                settings.lead_economist_role_id,
                settings.economist_role_id,
            }
        ):
            can_update_status = can_update_status and can_manage_subordinate_role
        can_update_manager = False  # legacy users.id_parent; UI uses unit hierarchy
        if (
            UserActionBuilder._requires_hierarchy_management(current_user)
            and is_hierarchy_subordinate is not True
        ):
            if target_role_id != settings.contractor_role_id:
                can_update_status = False
            can_update_role = False
            can_update_manager = False
        return UserActionsSchema(
            can_manage_access=UserPolicy.can_manage_user_access(
                current_user, target_user_id=target_user_id, target_role_id=target_role_id,
            ),
            can_reset_password=UserPolicy.can_reset_user_password(
                current_user, target_user_id=target_user_id, target_role_id=target_role_id,
                is_in_reset_scope=is_in_password_reset_scope,
            ),
            can_view_profile=can_manage_subordinate_target,
            can_update_status=can_update_status,
            can_manage_contractor_unit_bindings=(
                UserPolicy.can_manage_contractor_unit_bindings(current_user)
                and target_role_id == settings.contractor_role_id
            ),
            can_update_role=can_update_role and target_role_id != settings.contractor_role_id,
            can_update_manager=can_update_manager,
            can_manage_manual_contractor=(
                UserPolicy.can_manage_manual_contractors(current_user)
                and target_role_id == settings.contractor_role_id
            ),
        )

    @staticmethod
    def build_me(current_user: CurrentUser) -> UserActionsSchema:
        return UserActionsSchema(
            can_manage_own_profile=UserPolicy.can_manage_own_profile(current_user),
            can_manage_credentials=current_user.status == "active",
            can_manage_own_unavailability=UserPolicy.can_manage_own_unavailability(current_user),
        )

    @staticmethod
    def build_subordinate_profile(
        current_user: CurrentUser,
        *,
        target_role_id: int,
    ) -> UserActionsSchema:
        can_manage_subordinate_target = _can_manage_subordinate_target(
            current_user,
            target_role_id=target_role_id,
        )
        can_update_manager_target_role = target_role_id in {
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }
        can_manage_subordinate = (
            UserPolicy.can_manage_subordinate_unavailability(current_user)
            and can_manage_subordinate_target
        )
        can_update_status = (
            UserPolicy.can_update_user_status(current_user)
            and can_manage_subordinate_target
        )
        return UserActionsSchema(
            can_view_profile=can_manage_subordinate_target,
            can_update_status=can_update_status,
            can_update_manager=False,  # legacy users.id_parent; UI uses unit hierarchy
            can_manage_subordinate_unavailability=can_manage_subordinate,
        )


class ContractorActionBuilder:
    @staticmethod
    def build_contractor_actions(
        current_user: CurrentUser,
        *,
        target_user_id: str | None = None,
        is_in_password_reset_scope: bool = False,
    ) -> UserActionsSchema:
        can_update_status = UserPolicy.can_update_contractor_profile_status(current_user)
        can_manage_manual_contractor = UserPolicy.can_manage_manual_contractors(current_user)
        return UserActionsSchema(
            can_reset_password=target_user_id is not None and UserPolicy.can_reset_user_password(
                current_user, target_user_id=target_user_id, target_role_id=settings.contractor_role_id,
                is_in_reset_scope=is_in_password_reset_scope,
            ),
            can_view_profile=UserPolicy.can_read_contractor_profile(current_user),
            can_update_role=False,
            can_update_status=can_update_status,
            can_manage_contractor_unit_bindings=UserPolicy.can_manage_contractor_unit_bindings(current_user),
            can_manage_manual_contractor=can_manage_manual_contractor,
        )


@dataclass(frozen=True, slots=True)
class ResolvedOfferActionContext:
    offer_owner_user_id: str | None
    request_owner_user_id: str
    request_id: str
    can_manage_request_in_scope: bool
    can_manage_offer_in_scope: bool
    has_department_offer_update_scope: bool
    can_accept_in_scope: bool
    can_reject_in_scope: bool
    offer_actions: OfferActionsSchema


class OfferActionResolver:
    def __init__(
        self,
        *,
        offers: OfferRepository,
        requests: RequestRepository,
        users: UserRepository,
    ) -> None:
        self._offers = offers
        self._requests = requests
        self._users = users

    async def _can_update_offer_status_in_scope(
        self,
        *,
        current_user: CurrentUser,
        request_owner_user_id: str,
        offer_owner_user_id: str | None,
        status: str,
    ) -> bool:
        users = self._users
        if has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_ACCEPT) and status == "accepted":
            if await DepartmentScopeService(users).is_user_in_current_user_department(
                current_user=current_user,
                target_user_id=request_owner_user_id,
            ):
                return True
        if has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_REJECT) and status == "rejected":
            if await DepartmentScopeService(users).is_user_in_current_user_department(
                current_user=current_user,
                target_user_id=request_owner_user_id,
            ):
                return True

        if not has_permission(current_user, PermissionCodes.OFFERS_STATUS_UPDATE):
            return False

        if current_user.role_id in {
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }:
            if not await StaffAccessScopeService(users).is_hierarchy_manager_of(
                current_user=current_user,
                request_owner_user_id=request_owner_user_id,
            ):
                return False

        return OfferPolicy.can_manage_offer(
            current_user,
            offer_owner_user_id=offer_owner_user_id,
            request_owner_user_id=request_owner_user_id,
        )

    async def _has_department_offer_update_scope(
        self,
        *,
        current_user: CurrentUser,
        request_owner_user_id: str,
    ) -> bool:
        if not has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_UPDATE):
            return False
        return await DepartmentScopeService(self._users).is_user_in_current_user_department(
            current_user=current_user,
            target_user_id=request_owner_user_id,
        )


    async def resolve_workspace_context(
        self,
        *,
        current_user: CurrentUser,
        offer_id: int,
    ) -> ResolvedOfferActionContext:
        offer = await self._offers.get_by_id(offer_id=offer_id)
        if offer is None:
            raise NotFound("Offer not found")

        request = await self._requests.get_by_id(request_id=offer.id_request)
        if request is None:
            raise NotFound("Request not found")
        offer_owner = await self._users.get_by_id(user_id=offer.id_user) if offer.id_user is not None else None
        if offer.id_user is not None and offer_owner is None:
            raise NotFound("Offer owner not found")

        staff_scope = StaffAccessScopeService(self._users)
        can_manage_in_scope = await staff_scope.can_manage_request_owner(
            current_user=current_user, request_owner_user_id=request.id_user,
        )
        can_manage_offer_in_scope = await staff_scope.is_hierarchy_manager_of(
            current_user=current_user, request_owner_user_id=request.id_user,
        )

        can_accept_in_scope = await self._can_update_offer_status_in_scope(
            current_user=current_user,
            request_owner_user_id=request.id_user,
            offer_owner_user_id=offer.id_user,
            status="accepted",
        )
        can_reject_in_scope = await self._can_update_offer_status_in_scope(
            current_user=current_user,
            request_owner_user_id=request.id_user,
            offer_owner_user_id=offer.id_user,
            status="rejected",
        )
        has_department_offer_update_scope = await self._has_department_offer_update_scope(
            current_user=current_user,
            request_owner_user_id=request.id_user,
        )
        has_other_accepted_offer = await self._requests.has_accepted_offer_for_request(
            request_id=request.id,
            exclude_offer_id=offer.id,
        )

        offer_actions = OfferActionBuilder.build(
            current_user,
            offer_owner_user_id=offer.id_user,
            request_owner_user_id=request.id_user,
            contractor_user_id=offer.id_user,
            offer_status=offer.status,
            request_status=request.status,
            can_manage_in_scope=can_manage_offer_in_scope,
            has_other_accepted_offer=has_other_accepted_offer,
            has_department_offer_update_scope=has_department_offer_update_scope,
            can_accept_in_scope=can_accept_in_scope,
            can_reject_in_scope=can_reject_in_scope,
            contractor_status=offer_owner.status if offer_owner is not None else None,
        )
        return ResolvedOfferActionContext(
            offer_owner_user_id=offer.id_user,
            request_owner_user_id=request.id_user,
            request_id=request.id,
            can_manage_request_in_scope=can_manage_in_scope,
            can_manage_offer_in_scope=can_manage_offer_in_scope,
            has_department_offer_update_scope=has_department_offer_update_scope,
            can_accept_in_scope=can_accept_in_scope,
            can_reject_in_scope=can_reject_in_scope,
            offer_actions=offer_actions,
        )
