from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from db import get_db
from db_models.favorite import Favorite
from db_models.user import User
from dependencies import get_current_user
from errors import api_error
from schemas.favorites import (
    FavoriteCreate,
    FavoriteListResponse,
    FavoriteResponse,
)

router = APIRouter(prefix="/favorites", tags=["Favorites"])


@router.get("", response_model=FavoriteListResponse)
def list_favorites(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    filters = Favorite.user_id == current_user.id
    total = db.scalar(
        select(func.count()).select_from(Favorite).where(filters)
    )
    favorites = db.scalars(
        select(Favorite)
        .where(filters)
        .order_by(Favorite.created_at.desc(), Favorite.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    return FavoriteListResponse(
        items=[FavoriteResponse.model_validate(item) for item in favorites],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.post(
    "",
    response_model=FavoriteResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_favorite(
    payload: FavoriteCreate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    favorite = Favorite(
        user_id=current_user.id,
        sign_label=payload.sign_label,
    )

    try:
        db.add(favorite)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise api_error(
            409,
            "favorite_already_exists",
            "This sign label is already in the user's favorites.",
        ) from exc
    except Exception:
        db.rollback()
        raise

    db.refresh(favorite)
    return FavoriteResponse.model_validate(favorite)


@router.delete("/{favorite_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_favorite(
    favorite_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    favorite = db.scalar(
        select(Favorite).where(
            Favorite.id == favorite_id,
            Favorite.user_id == current_user.id,
        )
    )

    if favorite is None:
        raise api_error(
            404,
            "favorite_not_found",
            "Favorite not found.",
        )

    try:
        db.delete(favorite)
        db.commit()
    except Exception:
        db.rollback()
        raise
