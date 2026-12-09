from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

NormativeFileStatus = Literal["actual", "outdated"]


class NormativeFileActionsSchema(BaseModel):
    can_download: bool = False
    can_replace: bool = False
    can_update_status: bool = False
    can_assign_department: bool = False


class NormativeCatalogSchema(BaseModel):
    unit_id: int
    name: str
    can_create: bool = False


class NormativeCatalogListData(BaseModel):
    items: list[NormativeCatalogSchema]


class NormativeCatalogListResponse(BaseModel):
    data: NormativeCatalogListData


class NormativeDepartmentAssignPayload(BaseModel):
    unit_id: int = Field(ge=1)


class NormativeFileItemSchema(BaseModel):
    id: int
    file_id: int
    original_name: str
    status: NormativeFileStatus
    created_at: str
    download_url: str
    unit_id: int | None
    unit_name: str | None
    actions: NormativeFileActionsSchema


class NormativeFileListData(BaseModel):
    items: list[NormativeFileItemSchema]


class NormativeFileListResponse(BaseModel):
    data: NormativeFileListData


class NormativeFileStatusUpdatePayload(BaseModel):
    status: NormativeFileStatus


class NormativeFileMutationResponseData(BaseModel):
    normative_id: int
    file_id: int


class NormativeFileMutationResponse(BaseModel):
    data: NormativeFileMutationResponseData


class NormativeFileStatusUpdateResponse(BaseModel):
    data: NormativeFileItemSchema
