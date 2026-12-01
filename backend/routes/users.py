from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from db import get_db
from db_models.user import User
from dependencies import get_current_user
from schemas.users import UserProfileResponse, UserProfileUpdate
from services.auth_service import deactivate_user_account
from services.user_service import (
    build_user_profile_response,
    update_user_profile,
)

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("/me", response_model=UserProfileResponse)
def get_my_profile(
    current_user: Annotated[User, Depends(get_current_user)],
):
    return build_user_profile_response(current_user)


@router.put("/me", response_model=UserProfileResponse)
def update_my_profile(
    payload: UserProfileUpdate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    return update_user_profile(db, current_user, payload)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_my_account(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    deactivate_user_account(db, user=current_user)
