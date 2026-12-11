from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from db import get_db
from dependencies import get_current_user
from db_models.user import User
from errors import api_error, authentication_error
from schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    RegisterPendingResponse,
    RegisterRequest,
    ResendRegistrationOtpRequest,
    ResetPasswordRequest,
    TokenResponse,
    VerifyRegistrationRequest,
    VerifyResetTokenRequest,
    VerifyResetTokenResponse,
)
from schemas.users import UserProfileResponse
from services.auth_service import (
    EmailAlreadyRegistered,
    InactiveAccount,
    InvalidCredentials,
    InvalidCurrentPassword,
    InvalidRefreshToken,
    InvalidResetToken,
    RefreshTokenReuseDetected,
    RegistrationAlreadyVerified,
    RegistrationOtpExpired,
    RegistrationOtpInvalid,
    RegistrationOtpNotFound,
    RegistrationOtpTooManyAttempts,
    authenticate_user,
    change_user_password,
    logout_all_refresh_tokens,
    logout_refresh_token,
    register_user,
    request_password_reset,
    resend_registration_otp,
    reset_user_password,
    rotate_refresh_token,
    verify_password_reset_token,
    verify_registration_otp,
)
from services.email_service import (
    EmailDeliveryError,
    EmailDeliveryNotConfigured,
)
from services.rate_limit import enforce_auth_rate_limit
from services.user_service import build_user_profile_response

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _token_response(tokens) -> TokenResponse:
    return TokenResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=tokens.expires_in,
        refresh_expires_in=tokens.refresh_expires_in,
    )


def _invalid_credentials_error():
    return api_error(
        401,
        "invalid_credentials",
        "Invalid email or password.",
        headers={"WWW-Authenticate": "Bearer"},
    )


@router.post(
    "/register",
    response_model=RegisterPendingResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def register(
    payload: RegisterRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:register")

    try:
        challenge = register_user(
            db,
            full_name=payload.full_name,
            email=payload.email,
            password=payload.password,
            phone=payload.phone,
            display_name=payload.display_name,
        )
    except EmailAlreadyRegistered as exc:
        raise api_error(
            409,
            "email_already_registered",
            "An account with this email address already exists.",
        ) from exc
    except EmailDeliveryNotConfigured as exc:
        raise api_error(
            503,
            "email_provider_not_configured",
            "Email delivery is not configured. Please contact support.",
        ) from exc
    except EmailDeliveryError as exc:
        raise api_error(
            503,
            "email_delivery_failed",
            "Unable to send the verification email right now. Please try again later.",
        ) from exc

    return RegisterPendingResponse(
        status="verification_required",
        message="A verification code was sent to your email address.",
        email=challenge.email,
        expires_in_seconds=challenge.expires_in_seconds,
        resend_available_in_seconds=challenge.resend_available_in_seconds,
    )


@router.post("/verify-registration", response_model=TokenResponse)
def verify_registration(
    payload: VerifyRegistrationRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:verify_registration")

    try:
        _user, tokens = verify_registration_otp(
            db,
            email=payload.email,
            otp=payload.otp,
        )
    except RegistrationOtpExpired as exc:
        raise api_error(
            400,
            "expired_otp",
            "This verification code has expired. Please request a new code.",
        ) from exc
    except RegistrationOtpTooManyAttempts as exc:
        raise api_error(
            400,
            "too_many_attempts",
            "Too many incorrect verification attempts. Please request a new code.",
        ) from exc
    except (RegistrationOtpInvalid, RegistrationOtpNotFound) as exc:
        raise api_error(
            400,
            "invalid_otp",
            "The verification code is invalid. Please check the code and try again.",
        ) from exc
    except RegistrationAlreadyVerified as exc:
        raise api_error(
            409,
            "email_already_verified",
            "This email address is already verified. Please log in.",
        ) from exc

    return _token_response(tokens)


@router.post("/resend-registration-otp", response_model=RegisterPendingResponse)
def resend_registration(
    payload: ResendRegistrationOtpRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:resend_registration_otp")

    try:
        challenge = resend_registration_otp(db, email=payload.email)
    except EmailDeliveryNotConfigured:
        # Do not reveal account state; log/handle internally by generic response.
        challenge = None
    except EmailDeliveryError:
        challenge = None

    # Generic response for unknown/verified/unverified/cooldown/delivery outcomes.
    # Use fixed values to avoid account-state leakage via timing/metadata differences.
    _ = challenge
    return RegisterPendingResponse(
        status="verification_required",
        message="If an account requires verification, a verification code was sent.",
        email=payload.email.strip().lower(),
        expires_in_seconds=600,
        resend_available_in_seconds=60,
    )


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:login")

    try:
        _user, tokens = authenticate_user(
            db,
            email=payload.email,
            password=payload.password,
        )
    except (InvalidCredentials, InactiveAccount) as exc:
        raise _invalid_credentials_error() from exc

    return _token_response(tokens)


@router.post("/refresh", response_model=TokenResponse)
def refresh(
    payload: RefreshRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:refresh")

    try:
        _user, tokens = rotate_refresh_token(
            db,
            raw_refresh_token=payload.refresh_token,
        )
    except RefreshTokenReuseDetected as exc:
        raise api_error(
            401,
            "refresh_token_reuse_detected",
            "Refresh token reuse was detected. All tokens in this family "
            "have been revoked. Please log in again.",
        ) from exc
    except (InvalidRefreshToken, InactiveAccount) as exc:
        raise api_error(
            401,
            "invalid_refresh_token",
            "The refresh token is invalid or has expired.",
        ) from exc

    return _token_response(tokens)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    payload: LogoutRequest,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:logout")

    logout_refresh_token(
        db,
        user_id=current_user.id,
        raw_refresh_token=payload.refresh_token,
    )


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all(
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:logout_all")

    logout_all_refresh_tokens(db, user_id=current_user.id)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:change_password")

    try:
        change_user_password(
            db,
            user=current_user,
            current_password=payload.current_password,
            new_password=payload.new_password,
        )
    except InvalidCurrentPassword as exc:
        raise api_error(
            400,
            "invalid_current_password",
            "Current password is incorrect.",
        ) from exc
    except InactiveAccount as exc:
        raise authentication_error(
            "Invalid or expired access token.",
            "invalid_access_token",
        ) from exc


@router.post(
    "/forgot-password",
    response_model=ForgotPasswordResponse,
)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:forgot_password")

    try:
        request_password_reset(db, email=payload.email)
    except EmailDeliveryNotConfigured as exc:
        raise api_error(
            503,
            "email_provider_not_configured",
            "Password reset email delivery is not configured on the server.",
        ) from exc
    except EmailDeliveryError as exc:
        raise api_error(
            503,
            "email_delivery_failed",
            "Unable to deliver password reset email right now. Please try again later.",
        ) from exc

    return ForgotPasswordResponse(
        message=(
            "If an account exists with this email, password reset instructions "
            "have been sent."
        )
    )


@router.post(
    "/verify-reset-token",
    response_model=VerifyResetTokenResponse,
)
def verify_reset_token(
    payload: VerifyResetTokenRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:verify_reset_token")

    try:
        verify_password_reset_token(db, raw_token=payload.token)
    except InvalidResetToken as exc:
        raise api_error(
            400,
            "invalid_reset_token",
            "The password reset token is invalid or has expired.",
        ) from exc

    return VerifyResetTokenResponse(valid=True)


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
):
    enforce_auth_rate_limit(request, "auth:reset_password")

    try:
        reset_user_password(
            db,
            raw_token=payload.token,
            new_password=payload.new_password,
        )
    except InvalidResetToken as exc:
        raise api_error(
            400,
            "invalid_reset_token",
            "The password reset token is invalid or has expired.",
        ) from exc


@router.get("/me", response_model=UserProfileResponse)
def me(
    current_user: Annotated[User, Depends(get_current_user)],
):
    return build_user_profile_response(current_user)
