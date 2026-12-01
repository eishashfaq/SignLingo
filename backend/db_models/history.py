from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Optional

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    PrimaryKeyConstraint,
    String,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from db import Base

if TYPE_CHECKING:
    from db_models.user import User


HISTORY_EVENT_ISOLATED_RECOGNITION = "isolated_asl_recognition"
HISTORY_EVENT_TEXT_TO_SIGN = "text_to_sign"
HISTORY_EVENT_OTHER = "other"


class History(Base):
    __tablename__ = "history"
    __table_args__ = (
        PrimaryKeyConstraint("id", name="pk_history"),
        CheckConstraint(
            "event_type IN "
            "('isolated_asl_recognition', 'text_to_sign', 'other')",
            name="ck_history_event_type",
        ),
        CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="ck_history_confidence_range",
        ),
        Index("ix_history_user_created_at", "user_id", "created_at"),
        Index(
            "ix_history_user_event_created_at",
            "user_id",
            "event_type",
            "created_at",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "users.id",
            name="fk_history_user_id_users",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    result_label: Mapped[str] = mapped_column(String(255), nullable=False)
    confidence: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 4),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    event_metadata: Mapped[Optional[dict[str, Any]]] = mapped_column(
        "metadata",
        JSONB,
        nullable=True,
    )

    user: Mapped["User"] = relationship(back_populates="history")
