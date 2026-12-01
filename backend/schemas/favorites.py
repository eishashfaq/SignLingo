from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class FavoriteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sign_label: str = Field(min_length=1, max_length=255)

    @field_validator("sign_label")
    @classmethod
    def strip_sign_label(cls, value: str) -> str:
        stripped = value.strip()

        if not stripped:
            raise ValueError("Sign label must not be blank.")

        return stripped


class FavoriteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    sign_label: str
    created_at: datetime


class FavoriteListResponse(BaseModel):
    items: list[FavoriteResponse]
    total: int
    limit: int
    offset: int
