from typing import Literal

from fastapi import APIRouter, Depends, Path, Query

from app.api.dependencies import get_current_user, get_uow
from app.core.uow import UnitOfWork
from app.domain.auth_context import CurrentUser
from app.schemas.inbound_mail import (InboundMailAssignmentPayload, InboundMailAssignmentResult,
    InboundMailDetail, InboundMailList, InboundMailRequestOptions, InboundMailSummary)
from app.services.inbound_mail_review import InboundMailReviewService

router = APIRouter(prefix="/inbound-mail")


@router.get("", response_model=InboundMailList)
async def list_mail(view: Literal["pending", "spam", "all"] = "pending", before_id: int = Query(0, ge=0),
                    current_user: CurrentUser = Depends(get_current_user), uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        return await InboundMailReviewService(uow).list(current_user=current_user, view=view, before_id=before_id)


@router.get("/request-options", response_model=InboundMailRequestOptions)
async def request_options(search: str = Query("", max_length=256), current_user: CurrentUser = Depends(get_current_user),
                          uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        return {"items": await InboundMailReviewService(uow).request_options(current_user=current_user, search=search)}


@router.get("/{email_id}", response_model=InboundMailDetail)
async def mail_detail(email_id: int = Path(ge=1), current_user: CurrentUser = Depends(get_current_user),
                      uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        return await InboundMailReviewService(uow).detail(current_user=current_user, email_id=email_id)


@router.post("/{email_id}/spam", response_model=InboundMailSummary)
async def mark_spam(email_id: int = Path(ge=1), current_user: CurrentUser = Depends(get_current_user),
                    uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        return await InboundMailReviewService(uow).mark_spam(current_user=current_user, email_id=email_id)


@router.post("/{email_id}/assign", response_model=InboundMailAssignmentResult)
async def assign_mail(payload: InboundMailAssignmentPayload, email_id: int = Path(ge=1),
                      current_user: CurrentUser = Depends(get_current_user), uow: UnitOfWork = Depends(get_uow)):
    async with uow:
        return await InboundMailReviewService(uow).assign(current_user=current_user, email_id=email_id, request_id=payload.request_id)
