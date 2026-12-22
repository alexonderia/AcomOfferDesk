from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter, Body, Depends, File, Form, Path as PathParam, Query, UploadFile
from pydantic import ValidationError

from app.api.action_flags import OfferActionBuilder, OfferActionResolver, RequestActionBuilder
from app.api.dependencies import get_current_user, get_uow
from app.core.uow import UnitOfWork
from app.domain.exceptions import Conflict
from app.domain.policies import CurrentUser
from app.schemas.offers import ContractorInfoResponse, ManualOfferCreateResponse, ManualOfferEligibleContractorItem, ManualOfferEligibleContractorListData, ManualOfferEligibleContractorListResponse, ManualContractorCreatePayload, OfferEditPayload, OfferEditResponse, OfferFileMutationResponse, OfferStatusMutationResponse, OfferStatusUpdatePayload, OfferWorkspaceResponse
from app.schemas.requests import RequestFileSchema
from app.schemas.offers import OfferContractorAssignmentPayload, OfferContractorAssignmentResponse
from app.schemas.offers import OfferEmailListResponse, OfferEmailDetailResponse
from app.schemas.users import (
    ManualContractorDuplicateItemSchema,
    ManualContractorDuplicateListData,
    ManualContractorDuplicateListResponse,
)
from app.services.offer_factory import build_offer_service
from app.services.files import FileService, PreparedUpload
from app.domain.offer_models import ManualContractorCreateInput

router = APIRouter()


def _request_id_as_str(value: str | int) -> str:
    return str(value)


def _request_file_schema(file_item) -> RequestFileSchema:
    return RequestFileSchema(
        id=file_item.id,
        path=file_item.path,
        name=file_item.name,
        download_url=f"/api/v1/files/{file_item.id}/download",
    )


def _offer_action_resolver(uow: UnitOfWork) -> OfferActionResolver:
    return OfferActionResolver(
        offers=uow.offers,
        requests=uow.requests,
        users=uow.users,
    )


@router.get("/offers", response_model=ContractorInfoResponse)
async def get_contractor_info(
    id_user: str = Query(..., min_length=1),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> ContractorInfoResponse:
    async with uow:
        service = build_offer_service(uow)
        contractor = await service.get_contractor_info(current_user=current_user, contractor_user_id=id_user)

    return ContractorInfoResponse(
        data={
            "user_id": contractor.user_id,
            "status": contractor.status,
            "full_name": contractor.full_name,
            "phone": contractor.phone,
            "mail": contractor.mail,
            "company_name": contractor.company_name,
            "inn": contractor.inn,
            "company_phone": contractor.company_phone,
            "company_mail": contractor.company_mail,
            "address": contractor.address,
            "note": contractor.note,
        },
    )


@router.post("/requests/{request_id}/offers/manual", response_model=ManualOfferCreateResponse)
async def create_manual_offer(
    request_id: str = PathParam(..., min_length=1),
    contractor_mode: str = Form(...),
    contractor_user_id: str | None = Form(default=None),
    company_name: str | None = Form(default=None),
    inn: str | None = Form(default=None),
    company_phone: str | None = Form(default=None),
    company_mail: str | None = Form(default=None),
    address: str | None = Form(default=None),
    note: str | None = Form(default=None),
    offer_amount: float | None = Form(default=None),
    files: list[UploadFile] = File(default_factory=list),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> ManualOfferCreateResponse:
    normalized_mode = contractor_mode.strip().lower()
    if normalized_mode not in {"existing", "new"}:
        raise Conflict("Unsupported contractor mode")

    if normalized_mode == "existing":
        normalized_contractor_user_id = (contractor_user_id or "").strip()
        if not normalized_contractor_user_id:
            raise Conflict("Existing contractor is required")
        manual_contractor_data = None
    else:
        normalized_contractor_user_id = None
        try:
            validated_payload = ManualContractorCreatePayload(
                company_name=(company_name or ""),
                inn=(inn or ""),
                company_phone=(company_phone or ""),
                company_mail=company_mail,
                address=address,
                note=note,
            )
        except ValidationError as exc:
            error = exc.errors()[0] if exc.errors() else None
            message = error.get("msg") if isinstance(error, dict) else None
            raise Conflict(message or "Invalid manual contractor payload") from exc

        manual_contractor_data = ManualContractorCreateInput(
            company_name=validated_payload.company_name,
            inn=validated_payload.inn,
            company_phone=validated_payload.company_phone,
            company_mail=validated_payload.company_mail,
            address=validated_payload.address,
            note=validated_payload.note,
        )

    validator = FileService()
    prepared_uploads: list[PreparedUpload] = []
    for file in files:
        prepared = await validator.prepare_upload(file)
        prepared_uploads.append(prepared)

    offer_file_service: FileService | None = None
    try:
        async with uow:
            offer_file_service = FileService(uow.files)
            service = build_offer_service(uow, file_service=offer_file_service)
            result = await service.create_manual_offer(
                current_user=current_user,
                request_id=request_id,
                contractor_user_id=normalized_contractor_user_id,
                contractor_data=manual_contractor_data,
                offer_amount=offer_amount,
                files=prepared_uploads,
            )
    except Exception:
        if offer_file_service is not None:
            await offer_file_service.cleanup_tracked_objects()
        raise

    return ManualOfferCreateResponse(
        data={
            "offer_id": result.offer_id,
            "request_id": _request_id_as_str(result.request_id),
            "contractor_user_id": result.contractor_user_id,
            "contractor_created": result.contractor_created,
        },
    )


@router.get(
    "/requests/{request_id}/offers/manual/eligible-contractors",
    response_model=ManualOfferEligibleContractorListResponse,
)
async def list_eligible_manual_offer_contractors(
    request_id: str = PathParam(..., min_length=1),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> ManualOfferEligibleContractorListResponse:
    async with uow:
        items = await build_offer_service(uow).list_eligible_contractors_for_manual_offer(
            current_user=current_user,
            request_id=request_id,
        )
    return ManualOfferEligibleContractorListResponse(
        data=ManualOfferEligibleContractorListData(
            items=[ManualOfferEligibleContractorItem(**item.__dict__) for item in items]
        )
    )


@router.get(
    "/requests/{request_id}/offers/manual/contractor-duplicates",
    response_model=ManualContractorDuplicateListResponse,
)
async def list_manual_offer_contractor_duplicates(
    request_id: str = PathParam(..., min_length=1),
    company_name: str | None = Query(default=None, max_length=256),
    inn: str | None = Query(default=None, max_length=32),
    company_mail: str | None = Query(default=None, max_length=256),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> ManualContractorDuplicateListResponse:
    async with uow:
        items = await build_offer_service(uow).list_manual_offer_contractor_duplicates(
            current_user=current_user, request_id=request_id,
            company_name=company_name, inn=inn, company_mail=company_mail,
        )
    return ManualContractorDuplicateListResponse(
        data=ManualContractorDuplicateListData(
            items=[ManualContractorDuplicateItemSchema(**item.__dict__) for item in items],
        ),
    )


@router.get("/offers/{offer_id}/workspace", response_model=OfferWorkspaceResponse)
async def get_offer_workspace(
    offer_id: int = PathParam(..., ge=1),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> OfferWorkspaceResponse:
    async with uow:
        service = build_offer_service(uow)
        item = await service.get_workspace(current_user=current_user, offer_id=offer_id)
        resolved = await _offer_action_resolver(uow).resolve_workspace_context(
            current_user=current_user,
            offer_id=offer_id,
        )
    request_actions = RequestActionBuilder.build(
        current_user,
        owner_user_id=item.request.owner_user_id,
        status=item.request.status,
        can_manage_in_scope=getattr(resolved, "can_manage_request_in_scope", False),
        can_create_offer=False,
    )

    return OfferWorkspaceResponse(
        data={
            "request": {
                "request_id": _request_id_as_str(item.request.request_id),
                "description": item.request.description,
                "status": item.request.status,
                "status_label": item.request.status_label,
                "initial_amount": item.request.initial_amount if request_actions.can_view_amounts else None,
                "final_amount": item.request.final_amount if request_actions.can_view_amounts else None,
                "deadline_at": item.request.deadline_at,
                "owner_user_id": item.request.owner_user_id,
                "owner_full_name": item.request.owner_full_name,
                "owner_phone": item.request.owner_phone,
                "owner_mail": item.request.owner_mail,
                "created_at": item.request.created_at,
                "updated_at": item.request.updated_at,
                "closed_at": item.request.closed_at,
                "files": [_request_file_schema(file_item) for file_item in item.request.files],
                "actions": request_actions,
            },
            "offer": {
                "offer_id": item.offer.offer_id,
                "status": item.offer.status,
                "status_label": item.offer.status_label,
                "offer_amount": item.offer.offer_amount,
                "created_at": item.offer.created_at,
                "updated_at": item.offer.updated_at,
                "files": [_request_file_schema(file_item) for file_item in item.offer.files],
                "actions": resolved.offer_actions,
            },
            "offers": [
                {
                    "offer_id": request_offer.offer_id,
                    "status": request_offer.status,
                    "status_label": request_offer.status_label,
                    "offer_amount": request_offer.offer_amount,
                    "created_at": request_offer.created_at,
                    "updated_at": request_offer.updated_at,
                    "files": [_request_file_schema(file_item) for file_item in request_offer.files],
                    "actions": OfferActionBuilder.build(
                        current_user,
                        offer_owner_user_id=request_offer.owner_user_id,
                        request_owner_user_id=item.request.owner_user_id,
                        contractor_user_id=request_offer.owner_user_id,
                        contractor_status=item.contractor.status if item.contractor is not None else None,
                        offer_status=request_offer.status,
                        request_status=item.request.status,
                        can_manage_in_scope=getattr(resolved, "can_manage_offer_in_scope", False),
                        has_other_accepted_offer=any(
                            other.offer_id != request_offer.offer_id and other.status == "accepted"
                            for other in item.offers
                        ),
                        has_department_offer_update_scope=getattr(
                            resolved,
                            "has_department_offer_update_scope",
                            False,
                        ),
                        can_accept_in_scope=getattr(resolved, "can_accept_in_scope", False),
                        can_reject_in_scope=getattr(resolved, "can_reject_in_scope", False),
                    ),
                }
                for request_offer in item.offers
            ],
            "contractor": {
                "user_id": item.contractor.user_id,
                "status": item.contractor.status,
                "full_name": item.contractor.full_name,
                "phone": item.contractor.phone,
                "mail": item.contractor.mail,
                "company_name": item.contractor.company_name,
                "inn": item.contractor.inn,
                "company_phone": item.contractor.company_phone,
                "company_mail": item.contractor.company_mail,
                "address": item.contractor.address,
                "note": item.contractor.note,
            } if item.contractor is not None else None,
        },
    )


@router.patch("/offers/{offer_id}/status", response_model=OfferStatusMutationResponse)
async def update_offer_status(
    payload: OfferStatusUpdatePayload = Body(...),
    offer_id: int = PathParam(..., ge=1),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> OfferStatusMutationResponse:
    async with uow:
        service = build_offer_service(uow)
        status = await service.update_status(current_user=current_user, offer_id=offer_id, status=payload.status)

    return OfferStatusMutationResponse(
        data={"offer_id": offer_id, "status": status},
    )


@router.get("/offers/{offer_id}/contractor-options", response_model=ManualOfferEligibleContractorListResponse)
async def contractor_assignment_options(offer_id: int = PathParam(ge=1),
        current_user: CurrentUser = Depends(get_current_user), uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        options = await build_offer_service(uow).list_contractor_assignment_options(current_user=current_user, offer_id=offer_id)
        return {"data": {"items": [asdict(item) for item in options]}}


@router.patch("/offers/{offer_id}/contractor", response_model=OfferContractorAssignmentResponse)
async def assign_offer_contractor(payload: OfferContractorAssignmentPayload, offer_id: int = PathParam(ge=1),
        current_user: CurrentUser = Depends(get_current_user), uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        target_id, merged = await build_offer_service(uow).assign_contractor(
            current_user=current_user, offer_id=offer_id, contractor_user_id=payload.contractor_user_id)
        return {"offer_id": target_id, "merged_from_offer_id": offer_id if merged else None}


@router.get("/offers/{offer_id}/emails", response_model=OfferEmailListResponse)
async def list_offer_emails(offer_id: int = PathParam(ge=1), after_id: int = Query(default=0, ge=0),
        current_user: CurrentUser = Depends(get_current_user), uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        items, has_more = await build_offer_service(uow).list_emails(current_user=current_user, offer_id=offer_id, after_id=after_id)
        return {"items": [asdict(item) for item in items], "has_more": has_more}


@router.get("/offers/{offer_id}/emails/{email_id}", response_model=OfferEmailDetailResponse)
async def get_offer_email(offer_id: int = PathParam(ge=1), email_id: int = PathParam(ge=1),
        current_user: CurrentUser = Depends(get_current_user), uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        body, files = await build_offer_service(uow).get_email(current_user=current_user, offer_id=offer_id, email_id=email_id)
        return {"body": body, "files": [_request_file_schema(file) for file in files]}


@router.patch("/offers/{offer_id}", response_model=OfferEditResponse)
async def update_offer(
    payload: OfferEditPayload = Body(...),
    offer_id: int = PathParam(..., ge=1),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> OfferEditResponse:
    async with uow:
        service = build_offer_service(uow)
        offer_amount = await service.update_amount(
            current_user=current_user,
            offer_id=offer_id,
            offer_amount=payload.offer_amount,
        )

    return OfferEditResponse(
        data={"offer_id": offer_id, "offer_amount": offer_amount},
    )


@router.post("/offers/{offer_id}/files", response_model=OfferFileMutationResponse)
async def add_offer_file(
    offer_id: int = PathParam(..., ge=1),
    file: UploadFile = File(...),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> OfferFileMutationResponse:
    prepared = await FileService().prepare_upload(file)

    offer_file_service: FileService | None = None
    try:
        async with uow:
            offer_file_service = FileService(uow.files)
            service = build_offer_service(uow, file_service=offer_file_service)
            file_id = await service.add_file(
                current_user=current_user,
                offer_id=offer_id,
                upload=prepared,
            )
    except Exception:
        if offer_file_service is not None:
            await offer_file_service.cleanup_tracked_objects()
        raise

    return OfferFileMutationResponse(
        data={"offer_id": offer_id, "file_id": file_id},
    )


@router.delete("/offers/{offer_id}/files/{file_id}", response_model=OfferFileMutationResponse)
async def delete_offer_file(
    offer_id: int = PathParam(..., ge=1),
    file_id: int = PathParam(..., ge=1),
    current_user: CurrentUser = Depends(get_current_user),
    uow: UnitOfWork = Depends(get_uow),
) -> OfferFileMutationResponse:
    async with uow:
        service = build_offer_service(uow)
        await service.remove_file(current_user=current_user, offer_id=offer_id, file_id=file_id)

    return OfferFileMutationResponse(
        data={"offer_id": offer_id, "file_id": file_id},
    )
