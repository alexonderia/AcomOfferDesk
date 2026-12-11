from __future__ import annotations

from app.core.config import settings
from app.domain.authorization import has_permission
from app.domain.exceptions import Forbidden, NotFound
from app.domain.permissions import PermissionCodes
from app.domain.policies import CurrentUser, RequestPolicy, UserPolicy
from app.services.contractor_units import ContractorUnitService
from app.services.department_scope import DepartmentScopeService
from app.services.normative_files import NormativeFileService
from app.services.unit_hierarchy import UnitHierarchyService
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.core.uow import UnitOfWork


class FileDownloadService:
    def __init__(self, uow, request_service_factory):
        self._uow = uow
        self._request_service_factory = request_service_factory

    async def authorize(self, *, current_user: CurrentUser, file_id: int):
        uow = self._uow
        can_download_business_files = has_permission(current_user, PermissionCodes.FILES_DOWNLOAD)
        if not can_download_business_files and not any(has_permission(current_user, permission) for permission in (
            PermissionCodes.NORMATIVE_FILES_READ, PermissionCodes.NORMATIVE_FILES_MANAGE, PermissionCodes.REQUESTS_READ, PermissionCodes.DEPARTMENT_REQUESTS_READ,
            PermissionCodes.FEEDBACK_READ,
        )):
            raise Forbidden("Insufficient permissions for file download")

        db_file = await uow.files.get_by_id(file_id)
        if db_file is None:
            raise NotFound("File not found")

        source_request_id = await uow.files.get_hidden_request_id(file_id=file_id)
        is_normative_file = await uow.files.is_normative_file(file_id=file_id)
        if source_request_id is not None:
            await self._request_service_factory().ensure_can_view_hidden_files(
                current_user=current_user, request_id=source_request_id,
            )
        elif await uow.files.is_feedback_file(file_id=file_id):
            UserPolicy.ensure_can_view_feedback(current_user)
        elif not is_normative_file and not can_download_business_files:
            raise Forbidden("Insufficient permissions for file download")
        elif is_normative_file:
            service = NormativeFileService(uow.files, users=uow.users)
            ids = await uow.files.get_normative_ids_by_file_id(file_id=file_id)
            if not ids:
                raise Forbidden("Нормативный документ недоступен")
            for normative_id in ids:
                try:
                    await service.ensure_can_download(current_user=current_user, normative_id=normative_id)
                    break
                except Forbidden:
                    continue
            else:
                raise Forbidden("Каталог нормативов находится вне доступных подразделений")
        else:
            mail_repo = getattr(uow, "inbound_offer_emails", None)
            if mail_repo is not None and has_permission(current_user, PermissionCodes.INBOUND_MAIL_READ):
                if await mail_repo.has_unassigned_file(file_id):
                    from app.services.inbound_mail_review import InboundMailReviewService
                    await InboundMailReviewService(uow).ensure_access(current_user)
                    return db_file
            request_owner_user_id = await uow.requests.get_request_owner_id_by_request_file_id(file_id=file_id)
            offer_owner_user_id = await uow.offers.get_request_owner_id_by_offer_file_id(file_id=file_id)
            mail_owner_ids = await mail_repo.list_file_request_owner_ids(file_id) if mail_repo is not None else []
            if all(owner_id is None for owner_id in (request_owner_user_id, offer_owner_user_id)) and not mail_owner_ids:
                raise Forbidden("Insufficient permissions for file download")

            is_allowed = False
            standard_scope_owner_ids: set[str] | None = None
            if (
                has_permission(current_user, PermissionCodes.REQUESTS_READ)
                or has_permission(current_user, PermissionCodes.OFFERS_WORKSPACE_READ)
            ):
                standard_scope_owner_ids = await _resolve_standard_owner_scope_ids_for_current_user(
                    uow=uow,
                    current_user=current_user,
                )

            def _owner_in_standard_scope(owner_user_id: str) -> bool:
                if standard_scope_owner_ids is None:
                    return True
                return owner_user_id in standard_scope_owner_ids

            if (
                request_owner_user_id is not None
                and has_permission(current_user, PermissionCodes.REQUESTS_READ)
                and _owner_in_standard_scope(request_owner_user_id)
            ):
                is_allowed = True
            if (
                not is_allowed
                and offer_owner_user_id is not None
                and has_permission(current_user, PermissionCodes.OFFERS_WORKSPACE_READ)
                and _owner_in_standard_scope(offer_owner_user_id)
            ):
                is_allowed = True

            if not is_allowed and has_permission(current_user, PermissionCodes.OFFERS_WORKSPACE_READ):
                is_allowed = any(_owner_in_standard_scope(owner_id) for owner_id in mail_owner_ids)

            if not is_allowed:
                department_scope_owner_ids = await _resolve_department_owner_scope_ids_for_current_user(
                    uow=uow,
                    current_user=current_user,
                )
                if request_owner_user_id is not None and has_permission(
                    current_user,
                    PermissionCodes.DEPARTMENT_REQUESTS_READ,
                ):
                    is_allowed = request_owner_user_id in department_scope_owner_ids

            if not is_allowed:
                raise Forbidden("Insufficient permissions for file download")
        return db_file


async def _resolve_department_owner_scope_ids_for_current_user(
    *,
    uow: UnitOfWork,
    current_user: CurrentUser,
) -> set[str]:
    if current_user.role_id not in {
        settings.project_manager_role_id,
        settings.lead_economist_role_id,
        settings.economist_role_id,
    }:
        return set()
    return set(
        await DepartmentScopeService(uow.users).resolve_department_owner_ids_for_current_user(
            current_user=current_user,
        )
    )


async def _resolve_standard_owner_scope_ids_for_current_user(
    *,
    uow: UnitOfWork,
    current_user: CurrentUser,
) -> set[str] | None:
    if current_user.role_id == settings.superadmin_role_id:
        return None
    if current_user.role_id in {
        settings.project_manager_role_id,
        settings.lead_economist_role_id,
        settings.economist_role_id,
    }:
        visible_user_ids = await UnitHierarchyService(uow.users).get_visible_user_ids(
            current_user=current_user,
        )
        if visible_user_ids is None:
            return None
        return visible_user_ids
    return set()
