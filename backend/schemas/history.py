from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

HistoryEventType = Literal[
    "isolated_asl_recognition",
    "text_to_sign",
    "other",
]


class HistoryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_type: HistoryEventType
    result_label: str = Field(min_length=1, max_length=255)
    confidence: float | None = Field(default=None, ge=0, le=1)
    metadata: dict[str, Any] | None = None

    @field_validator("result_label")
    @classmethod
    def strip_result_label(cls, value: str) -> str:
        stripped = value.strip()

        if not stripped:
            raise ValueError("Result label must not be blank.")

        return stripped


class HistoryResponse(BaseModel):
    id: uuid.UUID
    event_type: HistoryEventType
    result_label: str
    confidence: float | None = None
    created_at: datetime
    metadata: dict[str, Any] | None = None


class HistoryListResponse(BaseModel):
    items: list[HistoryResponse]
    total: int
    limit: int
    offset: int


class HistoryClearResponse(BaseModel):
    deleted: int
