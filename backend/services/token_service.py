from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt

from config import get_auth_settings, get_email_settings, get_registration_otp_settings


class AccessTokenError(Exception):
    """Raised when an access token is missing, invalid, or expired."""


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def create_access_token(
    user_id: uuid.UUID,
    expires_delta: Optional[timedelta] = None,
) -> str:
    settings = get_auth_settings()
    now = utc_now()
    expires_at = now + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.access_token_expire_minutes)
    )

    payload = {
        "sub": str(user_id),
        "type": "access",
        "jti": secrets.token_urlsafe(16),
        "iat": now,
        "nbf": now,
        "exp": expires_at,
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
    }

    return jwt.encode(
        payload,
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )


def decode_access_token(token: str) -> uuid.UUID:
    settings = get_auth_settings()

    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
            options={
                "require": ["sub", "type", "iat", "nbf", "exp", "iss", "aud"],
            },
        )
    except jwt.InvalidTokenError as exc:
        raise AccessTokenError("Invalid or expired access token.") from exc

    if payload.get("type") != "access":
        raise AccessTokenError("Invalid access token type.")

    try:
        return uuid.UUID(str(payload["sub"]))
    except (KeyError, TypeError, ValueError) as exc:
        raise AccessTokenError("Invalid access token subject.") from exc


def access_token_expires_in() -> int:
    return get_auth_settings().access_token_expire_minutes * 60


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_refresh_token(token: str) -> str:
    return hash_token(token)


def refresh_expires_at() -> datetime:
    return utc_now() + timedelta(days=get_auth_settings().refresh_token_expire_days)


def refresh_token_expires_in() -> int:
    return get_auth_settings().refresh_token_expire_days * 24 * 60 * 60


def generate_password_reset_token() -> str:
    return secrets.token_urlsafe(32)


def password_reset_expires_at() -> datetime:
    minutes = get_email_settings().password_reset_expire_minutes
    return utc_now() + timedelta(minutes=minutes)


def generate_registration_otp() -> str:
    # Six-digit numeric OTP generated with cryptographic randomness.
    return f"{secrets.randbelow(900000) + 100000:06d}"


def hash_registration_otp(email: str, otp: str) -> str:
    # Keyed hash (HMAC-SHA256) so a leaked DB cannot be brute-forced offline
    # without the server-side secret (unlike plain SHA-256 of a 6-digit code).
    import hmac

    settings = get_registration_otp_settings()
    message = f"{email.strip().lower()}:{otp}".encode("utf-8")
    return hmac.new(
        settings.secret.encode("utf-8"),
        message,
        hashlib.sha256,
    ).hexdigest()


def registration_otp_expires_at() -> datetime:
    minutes = get_registration_otp_settings().expire_minutes
    return utc_now() + timedelta(minutes=minutes)


def registration_otp_resend_available_at() -> datetime:
    seconds = get_registration_otp_settings().resend_cooldown_seconds
    return utc_now() + timedelta(seconds=seconds)
