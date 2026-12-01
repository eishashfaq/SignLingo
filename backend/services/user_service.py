from __future__ import annotations

from sqlalchemy.orm import Session

from db_models.profile import Profile
from db_models.user import User
from schemas.users import UserProfileResponse, UserProfileUpdate
from services.token_service import utc_now


def _display_name(user: User) -> str:
    if user.profile is not None and user.profile.display_name:
        return user.profile.display_name

    return user.full_name


def _phone(user: User) -> str | None:
    if user.profile is not None and user.profile.phone is not None:
        return user.profile.phone

    return user.phone


def build_user_profile_response(user: User) -> UserProfileResponse:
    return UserProfileResponse(
        id=user.id,
        full_name=user.full_name,
        display_name=_display_name(user),
        email=user.email,
        phone=_phone(user),
        is_active=user.is_active,
        created_at=user.created_at,
        updated_at=user.updated_at,
    )


def update_user_profile(
    db: Session,
    user: User,
    payload: UserProfileUpdate,
) -> UserProfileResponse:
    profile = user.profile

    if profile is None:
        profile = Profile(
            display_name=user.full_name,
            email=user.email,
            phone=user.phone,
        )
        user.profile = profile

    fields_set = payload.model_fields_set

    if "full_name" in fields_set and payload.full_name is not None:
        user.full_name = payload.full_name

    if "display_name" in fields_set and payload.display_name is not None:
        profile.display_name = payload.display_name

    if "phone" in fields_set:
        user.phone = payload.phone
        profile.phone = payload.phone

    now = utc_now()
    profile.updated_at = now
    user.updated_at = now

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(user)

    return build_user_profile_response(user)
