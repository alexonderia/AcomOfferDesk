from __future__ import annotations
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4
from pydantic import BaseModel, Field


class OutboundEnvelope(BaseModel):
    type: str
    event_id: str = Field(default_factory=lambda: uuid4().hex)
    ts: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    request_id: str | None = None
    data: dict[str, Any] = Field(default_factory=dict)
