from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.requests import RequestFileSchema


class InboundMailActions(BaseModel):
    can_assign: bool = False
    can_mark_spam: bool = False


class InboundMailReview(BaseModel):
    total: int
    spam: int
    pending: int
    my_decision: Literal["pending", "spam"] | None


class InboundMailSummary(BaseModel):
    id: int
    subject: str
    sender_email: str
    received_at: datetime
    routing_status: Literal["unassigned", "spam"]
    processing_status: str
    reason_label: str
    review: InboundMailReview
    actions: InboundMailActions = Field(default_factory=InboundMailActions)


class InboundMailList(BaseModel):
    items: list[InboundMailSummary]
    has_more: bool


class InboundMailDetail(InboundMailSummary):
    body: str
    files: list[RequestFileSchema]


class InboundMailAssignmentPayload(BaseModel):
    request_id: str = Field(min_length=1, max_length=256, pattern=r"\S")


class InboundMailAssignmentResult(BaseModel):
    email_id: int
    request_id: str
    offer_id: int


class InboundMailRequestOption(BaseModel):
    request_id: str
    description: str | None


class InboundMailRequestOptions(BaseModel):
    items: list[InboundMailRequestOption]
