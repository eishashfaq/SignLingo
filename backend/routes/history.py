from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from db import get_db
from db_models.history import History
from db_models.user import User
from dependencies import get_current_user
from errors import api_error
from schemas.history import (
    HistoryClearResponse,
    HistoryCreate,
    HistoryEventType,
    HistoryListResponse,
    HistoryResponse,
)

router = APIRouter(prefix="/history", tags=["History"])


def _history_response(item: History) -> HistoryResponse:
    return HistoryResponse(
        id=item.id,
        event_type=item.event_type,
        result_label=item.result_label,
        confidence=float(item.confidence) if item.confidence is not None else None,
        created_at=item.created_at,
        metadata=item.event_metadata,
    )


@router.get("", response_model=HistoryListResponse)
def list_history(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    event_type: HistoryEventType | None = Query(default=None),
):
    filters = [History.user_id == current_user.id]

    if event_type is not None:
        filters.append(History.event_type == event_type)

    total = db.scalar(
        select(func.count()).select_from(History).where(*filters)
    )
    items = db.scalars(
        select(History)
        .where(*filters)
        .order_by(History.created_at.desc(), History.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    return HistoryListResponse(
        items=[_history_response(item) for item in items],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.post(
    "",
    response_model=HistoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_history(
    payload: HistoryCreate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    item = History(
        user_id=current_user.id,
        event_type=payload.event_type,
        result_label=payload.result_label,
        confidence=(
            Decimal(str(payload.confidence))
            if payload.confidence is not None
            else None
        ),
        event_metadata=payload.metadata,
    )

    try:
        db.add(item)
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(item)
    return _history_response(item)


@router.delete("/{history_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_history_item(
    history_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    item = db.scalar(
        select(History).where(
            History.id == history_id,
            History.user_id == current_user.id,
        )
    )

    if item is None:
        raise api_error(
            404,
            "history_not_found",
            "History entry not found.",
        )

    try:
        db.delete(item)
        db.commit()
    except Exception:
        db.rollback()
        raise


@router.delete("", response_model=HistoryClearResponse)
def clear_history(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    try:
        result = db.execute(
            delete(History).where(History.user_id == current_user.id)
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return HistoryClearResponse(deleted=result.rowcount or 0)
