from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from config import get_email_settings
from db_models.password_reset_token import PasswordResetToken
from db_models.profile import Profile
from db_models.refresh_token import RefreshToken
from db_models.user import User
from services import email_service
from services.passwords import (
    hash_password,
    verify_dummy_password,
    verify_password,
)
from services.token_service import (
    access_token_expires_in,
    create_access_token,
    generate_password_reset_token,
    generate_refresh_token,
    hash_refresh_token,
    hash_token,
    password_reset_expires_at,
    refresh_expires_at,
    refresh_token_expires_in,
    utc_now,
)


class EmailAlreadyRegistered(Exception):
    """Raised when a normalized email address already exists."""


class InvalidCredentials(Exception):
    """Raised when login credentials are not valid."""


class InvalidCurrentPassword(Exception):
    """Raised when the supplied current password does not match."""


class InactiveAccount(Exception):
    """Raised when a refresh token belongs to a disabled account."""


class InvalidRefreshToken(Exception):
    """Raised when a refresh token is missing, expired, or revoked."""


class InvalidResetToken(Exception):
    """Raised when a password reset token is invalid, expired, or already used."""


class RefreshTokenReuseDetected(Exception):
    """Raised when a previously rotated refresh token is reused."""


@dataclass(frozen=True)
class IssuedTokens:
    access_token: str
    refresh_token: str
    token_type: str = "bearer"

    @property
    def expires_in(self) -> int:
        return access_token_expires_in()

    @property
    def refresh_expires_in(self) -> int:
        return refresh_token_expires_in()


def _normalize_email(email: str) -> str:
    return email.strip().lower()


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _with_row_lock(db: Session, statement):
    """Apply FOR UPDATE when the active dialect supports row locking."""

    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else ""

    if dialect_name == "sqlite":
        return statement

    return statement.with_for_update()


def _issue_tokens(
    db: Session,
    user: User,
    *,
    family_id: Optional[uuid.UUID] = None,
    replaced_token: Optional[RefreshToken] = None,
) -> IssuedTokens:
    now = utc_now()
    refresh_token_value = generate_refresh_token()
    issued_family_id = family_id or uuid.uuid4()

    refresh_token_row = RefreshToken(
        user_id=user.id,
        token_hash=hash_refresh_token(refresh_token_value),
        family_id=issued_family_id,
        expires_at=refresh_expires_at(),
    )

    if replaced_token is not None:
        replaced_token.revoked_at = now
        replaced_token.revoked_reason = "rotated"
        replaced_token.replaced_by = refresh_token_row
        db.add(replaced_token)

    user.last_login_at = now
    db.add(refresh_token_row)
    db.flush()

    return IssuedTokens(
        access_token=create_access_token(user.id),
        refresh_token=refresh_token_value,
    )


def register_user(
    db: Session,
    *,
    full_name: str,
    email: str,
    password: str,
    phone: Optional[str] = None,
    display_name: Optional[str] = None,
) -> User:
    """Create a user account and profile directly (no registration OTP).

    The account is created as active and email-verified so normal login works
    immediately after registration. No access/refresh tokens are issued here.
    """

    normalized_email = _normalize_email(email)
    now = utc_now()

    statement = _with_row_lock(
        db,
        select(User).where(User.email == normalized_email),
    )
    existing_user = db.scalar(statement)

    if existing_user is not None:
        # Do not recreate or modify existing accounts.
        raise EmailAlreadyRegistered()

    user = User(
        full_name=full_name.strip(),
        email=normalized_email,
        password_hash=hash_password(password),
        phone=phone.strip() if phone else None,
        is_active=True,
        email_verified=True,
        email_verified_at=now,
    )

    profile = Profile(
        user=user,
        display_name=(display_name or full_name).strip(),
        email=normalized_email,
        phone=phone.strip() if phone else None,
    )

    db.add(user)
    db.add(profile)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise EmailAlreadyRegistered() from exc
    except Exception:
        db.rollback()
        raise

    return user


def authenticate_user(
    db: Session,
    *,
    email: str,
    password: str,
) -> tuple[User, IssuedTokens]:
    normalized_email = _normalize_email(email)
    user = db.scalar(select(User).where(User.email == normalized_email))

    if user is None:
        verify_dummy_password(password)
        raise InvalidCredentials()

    if not verify_password(password, user.password_hash):
        raise InvalidCredentials()

    # Preserve active-account protection. Registration OTP verification is no
    # longer required for login.
    if not user.is_active:
        raise InvalidCredentials()

    try:
        tokens = _issue_tokens(db, user)
        db.commit()
    except Exception:
        db.rollback()
        raise

    return user, tokens


def _revoke_family(
    db: Session,
    family_id: uuid.UUID,
    *,
    revoked_at: datetime,
    reason: str,
) -> None:
    db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.family_id == family_id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=revoked_at, revoked_reason=reason)
    )


def _revoke_user_refresh_tokens(
    db: Session,
    user_id: uuid.UUID,
    *,
    revoked_at: datetime,
    reason: str,
) -> None:
    """Revoke all active refresh tokens for a user across token families."""

    db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=revoked_at, revoked_reason=reason)
    )


def rotate_refresh_token(
    db: Session,
    *,
    raw_refresh_token: str,
) -> tuple[User, IssuedTokens]:
    token_hash = hash_refresh_token(raw_refresh_token)
    statement = _with_row_lock(
        db,
        select(RefreshToken).where(RefreshToken.token_hash == token_hash),
    )
    stored_token = db.scalar(statement)

    if stored_token is None:
        raise InvalidRefreshToken()

    now = utc_now()

    if stored_token.revoked_at is not None:
        if (
            stored_token.replaced_by_token_id is not None
            or stored_token.revoked_reason == "rotated"
        ):
            stored_token.reuse_detected_at = now
            _revoke_family(
                db,
                stored_token.family_id,
                revoked_at=now,
                reason="reuse_detected",
            )
            db.commit()
            raise RefreshTokenReuseDetected()

        raise InvalidRefreshToken()

    if _as_utc(stored_token.expires_at) <= now:
        stored_token.revoked_at = now
        stored_token.revoked_reason = "expired"
        db.commit()
        raise InvalidRefreshToken()

    user = db.get(User, stored_token.user_id)

    if user is None or not user.is_active:
        _revoke_family(
            db,
            stored_token.family_id,
            revoked_at=now,
            reason="inactive_account",
        )
        db.commit()
        raise InactiveAccount()

    try:
        tokens = _issue_tokens(
            db,
            user,
            family_id=stored_token.family_id,
            replaced_token=stored_token,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return user, tokens


def logout_refresh_token(
    db: Session,
    *,
    user_id: uuid.UUID,
    raw_refresh_token: str,
) -> None:
    token_hash = hash_refresh_token(raw_refresh_token)
    stored_token = db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash)
    )

    if stored_token is None or stored_token.user_id != user_id:
        return

    try:
        _revoke_family(
            db,
            stored_token.family_id,
            revoked_at=utc_now(),
            reason="logout",
        )
        db.commit()
    except Exception:
        db.rollback()
        raise


def logout_all_refresh_tokens(
    db: Session,
    *,
    user_id: uuid.UUID,
) -> None:
    """Revoke every active refresh-token session belonging to a user."""

    try:
        _revoke_user_refresh_tokens(
            db,
            user_id,
            revoked_at=utc_now(),
            reason="logout_all",
        )
        db.commit()
    except Exception:
        db.rollback()
        raise


def change_user_password(
    db: Session,
    *,
    user: User,
    current_password: str,
    new_password: str,
) -> None:
    """Verify the current password, update the hash, and revoke refresh sessions."""

    if not verify_password(current_password, user.password_hash):
        raise InvalidCurrentPassword()

    if not user.is_active:
        raise InactiveAccount()

    now = utc_now()
    user.password_hash = hash_password(new_password)
    user.updated_at = now

    try:
        _revoke_user_refresh_tokens(
            db,
            user.id,
            revoked_at=now,
            reason="password_changed",
        )
        db.commit()
    except Exception:
        db.rollback()
        raise


def deactivate_user_account(
    db: Session,
    *,
    user: User,
) -> None:
    """Safely deactivate an account and revoke all active refresh-token sessions."""

    now = utc_now()
    user.is_active = False
    user.updated_at = now

    try:
        _revoke_user_refresh_tokens(
            db,
            user.id,
            revoked_at=now,
            reason="account_deactivated",
        )
        db.commit()
    except Exception:
        db.rollback()
        raise


def _revoke_active_reset_tokens(
    db: Session,
    user_id: uuid.UUID,
    *,
    revoked_at: datetime,
) -> None:
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user_id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.revoked_at.is_(None),
        )
        .values(revoked_at=revoked_at)
    )


def request_password_reset(
    db: Session,
    *,
    email: str,
    provider: Optional[email_service.EmailProvider] = None,
) -> None:
    """Create a single-use reset token and send it via the configured email provider."""

    resolved_provider = (
        provider if provider is not None else email_service.get_email_provider()
    )
    email_settings = get_email_settings()

    normalized_email = _normalize_email(email)
    user = db.scalar(select(User).where(User.email == normalized_email))

    if user is None or not user.is_active:
        return

    now = utc_now()
    raw_token = generate_password_reset_token()
    reset_token = PasswordResetToken(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        expires_at=password_reset_expires_at(),
    )

    try:
        _revoke_active_reset_tokens(db, user.id, revoked_at=now)
        db.add(reset_token)
        db.flush()
        resolved_provider.send_password_reset_email(
            to_email=user.email,
            reset_token=raw_token,
            expires_minutes=email_settings.password_reset_expire_minutes,
            reset_url_base=email_settings.password_reset_url_base,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise


def _load_valid_reset_token(
    db: Session,
    *,
    raw_token: str,
    lock: bool,
) -> tuple[PasswordResetToken, User]:
    token_hash = hash_token(raw_token)
    statement = select(PasswordResetToken).where(
        PasswordResetToken.token_hash == token_hash
    )
    if lock:
        statement = _with_row_lock(db, statement)

    stored_token = db.scalar(statement)

    if (
        stored_token is None
        or stored_token.used_at is not None
        or stored_token.revoked_at is not None
    ):
        raise InvalidResetToken()

    now = utc_now()

    if _as_utc(stored_token.expires_at) <= now:
        if lock:
            stored_token.revoked_at = now
            db.commit()
        raise InvalidResetToken()

    user = db.get(User, stored_token.user_id)

    if user is None or not user.is_active:
        raise InvalidResetToken()

    return stored_token, user


def verify_password_reset_token(
    db: Session,
    *,
    raw_token: str,
) -> None:
    _load_valid_reset_token(db, raw_token=raw_token, lock=False)


def reset_user_password(
    db: Session,
    *,
    raw_token: str,
    new_password: str,
) -> None:
    stored_token, user = _load_valid_reset_token(
        db,
        raw_token=raw_token,
        lock=True,
    )
    now = utc_now()
    user.password_hash = hash_password(new_password)
    user.updated_at = now
    stored_token.used_at = now

    try:
        _revoke_active_reset_tokens(db, user.id, revoked_at=now)
        _revoke_user_refresh_tokens(
            db,
            user.id,
            revoked_at=now,
            reason="password_reset",
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
