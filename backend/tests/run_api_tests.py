from __future__ import annotations

import os
import sys
import time
import uuid
from collections import deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

os.environ["SIGNLINGO_ENV"] = "development"
os.environ["SIGNLINGO_JWT_SECRET"] = (
    "signlingo-test-only-secret-at-least-thirty-two-characters"
)
os.environ.pop("SIGNLINGO_DATABASE_URL", None)

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from db import get_db
from db_models import Base, PasswordResetToken, RefreshToken, User
from services import email_service, rate_limit
from services.token_service import create_access_token, hash_refresh_token, hash_token

password = "StrongPass1!"

engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)


@event.listens_for(engine, "connect")
def register_sqlite_functions(dbapi_connection, _connection_record):
    dbapi_connection.create_function(
        "btrim",
        1,
        lambda value: value.strip() if value is not None else value,
    )


TestingSessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
)
Base.metadata.create_all(engine)


def override_get_db():
    db = TestingSessionLocal()

    try:
        yield db
    finally:
        db.close()


main.app.dependency_overrides[get_db] = override_get_db
client = TestClient(main.app)

checks: list[str] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    if not condition:
        raise AssertionError(f"{name} failed. {detail}")

    checks.append(name)


def body(response):
    try:
        return response.json()
    except ValueError:
        return None


def expect(response, status_code: int, name: str) -> Any:
    check(
        name,
        response.status_code == status_code,
        f"Expected {status_code}, got {response.status_code}: {response.text}",
    )
    return body(response)


def register(email: str, *, full_name: str = "Test User") -> dict[str, Any]:
    response = client.post(
        "/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "password": password,
        },
    )
    return expect(response, 201, f"register {email}")


def login(email: str, supplied_password: str = password) -> dict[str, Any]:
    response = client.post(
        "/auth/login",
        json={"email": email, "password": supplied_password},
    )
    return expect(response, 200, f"login {email}")


def auth_headers(access_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {access_token}"}


# Existing endpoints remain available and unauthenticated.
expect(client.get("/health"), 200, "health endpoint")
status_body = expect(
    client.get("/recognition/status"),
    200,
    "recognition status endpoint",
)
check("recognition status payload", "ready" in status_body)
expect(client.get("/translation/status"), 200, "translation status endpoint")

# Registration, duplicate rejection, validation, and login.
user_a = register("USERA@Example.com", full_name="User A")
access_a = user_a["access_token"]
refresh_a = user_a["refresh_token"]
check("register returns bearer token", user_a["token_type"] == "bearer")
check("access token expiry", user_a["expires_in"] == 15 * 60)

duplicate = client.post(
    "/auth/register",
    json={
        "full_name": "Duplicate",
        "email": "usera@example.com",
        "password": password,
    },
)
expect(duplicate, 409, "duplicate registration rejection")

expect(
    client.post(
        "/auth/register",
        json={
            "full_name": "Bad Email",
            "email": "not-an-email",
            "password": password,
        },
    ),
    422,
    "invalid email rejection",
)
expect(
    client.post(
        "/auth/register",
        json={
            "full_name": "Weak Password",
            "email": "weak@example.com",
            "password": "password",
        },
    ),
    422,
    "weak password rejection",
)

login_a = login("USERA@EXAMPLE.COM")
check("login normalizes email", login_a["access_token"] != "")
refresh_login_a = login_a["refresh_token"]

invalid_login = client.post(
    "/auth/login",
    json={"email": "usera@example.com", "password": "WrongPass1!"},
)
invalid_body = expect(invalid_login, 401, "invalid login rejection")
check(
    "generic invalid credentials",
    invalid_body["detail"]["code"] == "invalid_credentials",
)
unknown_login = client.post(
    "/auth/login",
    json={"email": "missing@example.com", "password": password},
)
unknown_body = expect(unknown_login, 401, "unknown account rejection")
check(
    "unknown account uses same error",
    unknown_body["detail"]["message"]
    == invalid_body["detail"]["message"],
)

# Access-token validation and expiry.
me_a = expect(
    client.get("/auth/me", headers=auth_headers(access_a)),
    200,
    "auth me with valid token",
)
check("normalized stored email", me_a["email"] == "usera@example.com")
expect(client.get("/auth/me"), 401, "missing access token rejection")
expect(
    client.get("/auth/me", headers=auth_headers("not-a-jwt")),
    401,
    "malformed access token rejection",
)
expired_token = create_access_token(
    uuid.UUID(me_a["id"]),
    expires_delta=timedelta(seconds=-1),
)
expired_response = client.get(
    "/auth/me",
    headers=auth_headers(expired_token),
)
expect(expired_response, 401, "expired access token rejection")

# Refresh rotation, old-token rejection, and family revocation on reuse.
rotated = expect(
    client.post(
        "/auth/refresh",
        json={"refresh_token": refresh_login_a},
    ),
    200,
    "refresh token rotation",
)
refresh_rotated = rotated["refresh_token"]
check("refresh returns new token", refresh_rotated != refresh_login_a)

old_token_response = client.post(
    "/auth/refresh",
    json={"refresh_token": refresh_login_a},
)
old_token_body = expect(
    old_token_response,
    401,
    "old refresh token rejection",
)
check(
    "reuse detected",
    old_token_body["detail"]["code"] == "refresh_token_reuse_detected",
)
family_response = client.post(
    "/auth/refresh",
    json={"refresh_token": refresh_rotated},
)
expect(family_response, 401, "reuse revokes token family")

# Logout revokes the refresh family and is isolated per user.
user_b = register("userb@example.com", full_name="User B")
access_b = user_b["access_token"]
refresh_b = user_b["refresh_token"]

logout_login = login("usera@example.com")
cross_logout_response = client.post(
    "/auth/logout",
    headers=auth_headers(access_b),
    json={"refresh_token": logout_login["refresh_token"]},
)
expect(cross_logout_response, 204, "cross-user logout request returns 204")
cross_logout_refresh = expect(
    client.post(
        "/auth/refresh",
        json={"refresh_token": logout_login["refresh_token"]},
    ),
    200,
    "cross-user logout does not revoke victim token",
)
logout_response = client.post(
    "/auth/logout",
    headers=auth_headers(logout_login["access_token"]),
    json={"refresh_token": cross_logout_refresh["refresh_token"]},
)
expect(logout_response, 204, "logout")
expect(
    client.post(
        "/auth/refresh",
        json={"refresh_token": cross_logout_refresh["refresh_token"]},
    ),
    401,
    "logged-out refresh token rejection",
)

# Expired refresh token rejection.
expired_login = login("usera@example.com")
expired_refresh_token = expired_login["refresh_token"]
with TestingSessionLocal() as session:
    expired_row = session.scalar(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_refresh_token(expired_refresh_token)
        )
    )
    expired_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    session.commit()
expired_refresh_response = client.post(
    "/auth/refresh",
    json={"refresh_token": expired_refresh_token},
)
expired_refresh_body = expect(
    expired_refresh_response,
    401,
    "expired refresh token rejection",
)
check(
    "expired refresh token code",
    expired_refresh_body["detail"]["code"] == "invalid_refresh_token",
)
with TestingSessionLocal() as session:
    revoked_expired_row = session.scalar(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_refresh_token(expired_refresh_token)
        )
    )
    check(
        "expired refresh token marked revoked",
        revoked_expired_row.revoked_reason == "expired",
    )

# Inactive account rejection.
user_c = register("inactive@example.com", full_name="Inactive User")
me_c = expect(
    client.get("/auth/me", headers=auth_headers(user_c["access_token"])),
    200,
    "inactive user me before disable",
)
with TestingSessionLocal() as session:
    inactive_user = session.get(User, uuid.UUID(me_c["id"]))
    inactive_user.is_active = False
    session.commit()
inactive_login = client.post(
    "/auth/login",
    json={"email": "inactive@example.com", "password": password},
)
inactive_body = expect(inactive_login, 401, "inactive login rejection")
check(
    "inactive login is generic",
    inactive_body["detail"]["code"] == "invalid_credentials",
)
expect(
    client.get("/auth/me", headers=auth_headers(user_c["access_token"])),
    401,
    "inactive access token rejection",
)

# Profile retrieval and update.
profile_a = expect(
    client.get("/users/me", headers=auth_headers(access_a)),
    200,
    "profile retrieval",
)
check("profile defaults display name", profile_a["display_name"] == "User A")
updated_profile = expect(
    client.put(
        "/users/me",
        headers=auth_headers(access_a),
        json={
            "full_name": "User A Updated",
            "display_name": "A",
            "phone": "+1 555 0100",
        },
    ),
    200,
    "profile update",
)
check("profile full name updated", updated_profile["full_name"] == "User A Updated")
check("profile display name updated", updated_profile["display_name"] == "A")
check("profile phone updated", updated_profile["phone"] == "+1 555 0100")
expect(
    client.put(
        "/users/me",
        headers=auth_headers(access_a),
        json={"email": "new@example.com"},
    ),
    422,
    "email change rejection",
)
expect(
    client.put(
        "/users/me",
        headers=auth_headers(access_a),
        json={},
    ),
    422,
    "empty profile update rejection",
)
time.sleep(0.02)
display_only_profile = expect(
    client.put(
        "/users/me",
        headers=auth_headers(access_a),
        json={"display_name": "Display Only"},
    ),
    200,
    "profile display_name-only update",
)
check(
    "display_name updated",
    display_only_profile["display_name"] == "Display Only",
)
check(
    "display_name-only preserves full_name",
    display_only_profile["full_name"] == "User A Updated",
)
check(
    "display_name-only preserves phone",
    display_only_profile["phone"] == "+1 555 0100",
)
check(
    "display_name-only advances updated_at",
    datetime.fromisoformat(display_only_profile["updated_at"])
    > datetime.fromisoformat(updated_profile["updated_at"]),
)

# Favorites and cross-user isolation.
favorite = expect(
    client.post(
        "/favorites",
        headers=auth_headers(access_a),
        json={"sign_label": "Hello"},
    ),
    201,
    "favorite creation",
)
check("favorite label", favorite["sign_label"] == "Hello")
expect(
    client.post(
        "/favorites",
        headers=auth_headers(access_a),
        json={"sign_label": "Hello"},
    ),
    409,
    "duplicate favorite rejection",
)
favorite_list = expect(
    client.get("/favorites", headers=auth_headers(access_a)),
    200,
    "favorite listing",
)
check("favorite total", favorite_list["total"] == 1)
check("favorite item", favorite_list["items"][0]["id"] == favorite["id"])
other_favorites = expect(
    client.get("/favorites", headers=auth_headers(access_b)),
    200,
    "other user favorite listing",
)
check("other user favorites empty", other_favorites["total"] == 0)
expect(
    client.delete(
        f"/favorites/{favorite['id']}",
        headers=auth_headers(access_b),
    ),
    404,
    "cross-user favorite delete rejection",
)
expect(
    client.delete(
        f"/favorites/{favorite['id']}",
        headers=auth_headers(access_a),
    ),
    204,
    "favorite deletion",
)
expect(
    client.post(
        "/favorites",
        headers=auth_headers(access_a),
        json={"sign_label": "   "},
    ),
    422,
    "blank favorite rejection",
)
expect(
    client.get(
        "/favorites?limit=101",
        headers=auth_headers(access_a),
    ),
    422,
    "favorite limit validation",
)

# History creation, pagination, isolation, deletion, and clearing.
history_one = expect(
    client.post(
        "/history",
        headers=auth_headers(access_a),
        json={
            "event_type": "isolated_asl_recognition",
            "result_label": "Hello",
            "confidence": 0.95,
            "metadata": {"source": "test", "frame_count": 20},
        },
    ),
    201,
    "history creation",
)
check("history confidence", abs(history_one["confidence"] - 0.95) < 0.0001)
check("history metadata", history_one["metadata"]["source"] == "test")
history_two = expect(
    client.post(
        "/history",
        headers=auth_headers(access_a),
        json={
            "event_type": "text_to_sign",
            "result_label": "Thank you",
        },
    ),
    201,
    "second history creation",
)
page = expect(
    client.get(
        "/history?limit=1&offset=0",
        headers=auth_headers(access_a),
    ),
    200,
    "history pagination",
)
check("history page total", page["total"] == 2)
check("history page size", len(page["items"]) == 1)
filtered_asl = expect(
    client.get(
        "/history?event_type=isolated_asl_recognition",
        headers=auth_headers(access_a),
    ),
    200,
    "history event_type filtering (recognition)",
)
check("filtered recognition total", filtered_asl["total"] == 1)
check(
    "filtered recognition item",
    filtered_asl["items"][0]["result_label"] == "Hello",
)
filtered_tts = expect(
    client.get(
        "/history?event_type=text_to_sign",
        headers=auth_headers(access_a),
    ),
    200,
    "history event_type filtering (text_to_sign)",
)
check("filtered text_to_sign total", filtered_tts["total"] == 1)
check(
    "filtered text_to_sign item",
    filtered_tts["items"][0]["result_label"] == "Thank you",
)
other_history = expect(
    client.get("/history", headers=auth_headers(access_b)),
    200,
    "other user history listing",
)
check("other user history empty", other_history["total"] == 0)
expect(
    client.delete(
        f"/history/{history_one['id']}",
        headers=auth_headers(access_b),
    ),
    404,
    "cross-user history delete rejection",
)
expect(
    client.delete(
        f"/history/{history_one['id']}",
        headers=auth_headers(access_a),
    ),
    204,
    "history item deletion",
)
clear_response = expect(
    client.delete("/history", headers=auth_headers(access_a)),
    200,
    "history clearing",
)
check("history clear count", clear_response["deleted"] == 1)
check(
    "history empty after clear",
    expect(
        client.get("/history", headers=auth_headers(access_a)),
        200,
        "history empty listing",
    )["total"]
    == 0,
)
expect(
    client.post(
        "/history",
        headers=auth_headers(access_a),
        json={
            "event_type": "unsupported",
            "result_label": "Hello",
        },
    ),
    422,
    "history event type validation",
)
expect(
    client.post(
        "/history",
        headers=auth_headers(access_a),
        json={
            "event_type": "isolated_asl_recognition",
            "result_label": "Hello",
            "confidence": 1.5,
        },
    ),
    422,
    "history confidence validation",
)
expect(
    client.post(
        "/history",
        headers=auth_headers(access_a),
        json={
            "event_type": "isolated_asl_recognition",
            "result_label": "   ",
        },
    ),
    422,
    "history result label validation",
)

# Cross-user profile isolation.
profile_b = expect(
    client.get("/users/me", headers=auth_headers(access_b)),
    200,
    "other user profile retrieval",
)
check("other user profile isolated", profile_b["email"] == "userb@example.com")
check(
    "other user profile does not expose user A",
    profile_b["full_name"] == "User B",
)

# Logout-all revokes all active sessions for the user without affecting others.
user_d = register("userd@example.com", full_name="User D")
d_login_1 = login("userd@example.com")
d_login_2 = login("userd@example.com")
expect(client.post("/auth/logout-all"), 401, "logout-all requires auth")
expect(
    client.post(
        "/auth/logout-all",
        headers=auth_headers(d_login_1["access_token"]),
    ),
    204,
    "logout-all revokes user sessions",
)
expect(
    client.post(
        "/auth/refresh",
        json={"refresh_token": d_login_1["refresh_token"]},
    ),
    401,
    "logout-all revokes first session refresh token",
)
expect(
    client.post(
        "/auth/refresh",
        json={"refresh_token": d_login_2["refresh_token"]},
    ),
    401,
    "logout-all revokes second session refresh token",
)
rotated_b = expect(
    client.post("/auth/refresh", json={"refresh_token": refresh_b}),
    200,
    "logout-all does not revoke other user's refresh token",
)

# Change password verifies current password, validates new password, updates hash, and revokes sessions.
new_password = "NewStrongPass2!"
d_pre_change = login("userd@example.com")
expect(
    client.post(
        "/auth/change-password",
        json={"current_password": password, "new_password": new_password},
    ),
    401,
    "change-password requires auth",
)
wrong_current_resp = client.post(
    "/auth/change-password",
    headers=auth_headers(d_pre_change["access_token"]),
    json={"current_password": "WrongPass1!", "new_password": new_password},
)
wrong_current_body = expect(
    wrong_current_resp,
    400,
    "change-password rejects wrong current password",
)
check(
    "change-password wrong current password code",
    wrong_current_body["detail"]["code"] == "invalid_current_password",
)
expect(
    client.post(
        "/auth/change-password",
        headers=auth_headers(d_pre_change["access_token"]),
        json={"current_password": password, "new_password": "weak"},
    ),
    422,
    "change-password rejects weak new password",
)
expect(
    client.post(
        "/auth/change-password",
        headers=auth_headers(d_pre_change["access_token"]),
        json={"current_password": password, "new_password": new_password},
    ),
    204,
    "change-password succeeds",
)
expect(
    client.post(
        "/auth/refresh",
        json={"refresh_token": d_pre_change["refresh_token"]},
    ),
    401,
    "change-password revokes existing refresh tokens",
)
expect(
    client.post(
        "/auth/login",
        json={"email": "userd@example.com", "password": password},
    ),
    401,
    "old password rejected after change-password",
)
d_post_change = login("userd@example.com", supplied_password=new_password)
check(
    "new password accepted after change-password",
    d_post_change["access_token"] != "",
)

# Safe account deactivation via DELETE /users/me.
d_profile = expect(
    client.get("/users/me", headers=auth_headers(d_post_change["access_token"])),
    200,
    "user D profile before deactivation",
)
expect(client.delete("/users/me"), 401, "delete account requires auth")
expect(
    client.delete(
        "/users/me",
        headers=auth_headers(d_post_change["access_token"]),
    ),
    204,
    "deactivate account via DELETE /users/me",
)
expect(
    client.get("/auth/me", headers=auth_headers(d_post_change["access_token"])),
    401,
    "deactivated account access token rejected on /auth/me",
)
expect(
    client.get("/users/me", headers=auth_headers(d_post_change["access_token"])),
    401,
    "deactivated account access token rejected on /users/me",
)
expect(
    client.post(
        "/auth/refresh",
        json={"refresh_token": d_post_change["refresh_token"]},
    ),
    401,
    "deactivated account refresh token revoked",
)
deactivated_login = client.post(
    "/auth/login",
    json={"email": "userd@example.com", "password": new_password},
)
deactivated_login_body = expect(
    deactivated_login,
    401,
    "deactivated account login rejected",
)
check(
    "deactivated account login uses generic error",
    deactivated_login_body["detail"]["code"] == "invalid_credentials",
)
with TestingSessionLocal() as session:
    deactivated_row = session.get(User, uuid.UUID(d_profile["id"]))
    check("deactivated user row retained", deactivated_row is not None)
    check("deactivated user marked inactive", deactivated_row.is_active is False)

# Password reset workflow: fails honestly when unconfigured, works end-to-end with provider.
unconfigured_reset = client.post(
    "/auth/forgot-password",
    json={"email": "usera@example.com"},
)
unconfigured_body = expect(
    unconfigured_reset,
    503,
    "forgot-password rejects when no email provider configured",
)
check(
    "forgot-password unconfigured code",
    unconfigured_body["detail"]["code"] == "email_provider_not_configured",
)


class _RecordingEmailProvider:
    def __init__(self) -> None:
        self.sent: list[dict[str, Any]] = []

    def send_password_reset_email(
        self,
        *,
        to_email: str,
        reset_token: str,
        expires_minutes: int,
        reset_url_base: str | None = None,
    ) -> None:
        self.sent.append(
            {
                "to_email": to_email,
                "reset_token": reset_token,
                "expires_minutes": expires_minutes,
                "reset_url_base": reset_url_base,
            }
        )


recording_provider = _RecordingEmailProvider()
original_get_email_provider = email_service.get_email_provider
email_service.get_email_provider = lambda settings=None: recording_provider
try:
    reset_user_session = login("usera@example.com")
    unknown_reset = expect(
        client.post(
            "/auth/forgot-password",
            json={"email": "nobody-registered@example.com"},
        ),
        200,
        "forgot-password unknown email returns generic 200",
    )
    known_reset = expect(
        client.post(
            "/auth/forgot-password",
            json={"email": "USERA@Example.com"},
        ),
        200,
        "forgot-password registered email returns generic 200",
    )
    check(
        "forgot-password response avoids account enumeration",
        unknown_reset["message"] == known_reset["message"],
    )
    check("forgot-password sends only for active account", len(recording_provider.sent) == 1)

    first_reset_token = recording_provider.sent[0]["reset_token"]
    with TestingSessionLocal() as session:
        stored_reset = session.scalar(
            select(PasswordResetToken).where(
                PasswordResetToken.token_hash == hash_token(first_reset_token)
            )
        )
        check("reset token stored hashed", stored_reset is not None)
        check(
            "raw reset token not equal to stored hash",
            stored_reset.token_hash != first_reset_token,
        )

    # Requesting a second reset revokes the earlier active reset token.
    expect(
        client.post(
            "/auth/forgot-password",
            json={"email": "usera@example.com"},
        ),
        200,
        "second forgot-password request succeeds",
    )
    second_reset_token = recording_provider.sent[1]["reset_token"]
    expect(
        client.post(
            "/auth/verify-reset-token",
            json={"token": first_reset_token},
        ),
        400,
        "superseded reset token rejected",
    )
    verify_ok = expect(
        client.post(
            "/auth/verify-reset-token",
            json={"token": second_reset_token},
        ),
        200,
        "valid reset token accepted by verify-reset-token",
    )
    check("verify-reset-token returns valid true", verify_ok["valid"] is True)
    expect(
        client.post(
            "/auth/reset-password",
            json={"token": second_reset_token, "new_password": "weak"},
        ),
        422,
        "reset-password rejects weak password",
    )
    reset_password_value = "ResetStrongPass3!"
    expect(
        client.post(
            "/auth/reset-password",
            json={"token": second_reset_token, "new_password": reset_password_value},
        ),
        204,
        "reset-password succeeds",
    )
    expect(
        client.post(
            "/auth/verify-reset-token",
            json={"token": second_reset_token},
        ),
        400,
        "used reset token cannot be verified again",
    )
    expect(
        client.post(
            "/auth/reset-password",
            json={"token": second_reset_token, "new_password": "AnotherPass4!"},
        ),
        400,
        "used reset token cannot be reused",
    )
    expect(
        client.post(
            "/auth/refresh",
            json={"refresh_token": reset_user_session["refresh_token"]},
        ),
        401,
        "reset-password revokes active refresh sessions",
    )
    expect(
        client.post(
            "/auth/login",
            json={"email": "usera@example.com", "password": password},
        ),
        401,
        "old password rejected after reset",
    )
    post_reset_login = login("usera@example.com", supplied_password=reset_password_value)
    check("new password works after reset", post_reset_login["access_token"] != "")

    # Expired reset token rejection.
    expect(
        client.post(
            "/auth/forgot-password",
            json={"email": "usera@example.com"},
        ),
        200,
        "forgot-password for expiry test",
    )
    expiring_token = recording_provider.sent[2]["reset_token"]
    with TestingSessionLocal() as session:
        expiring_row = session.scalar(
            select(PasswordResetToken).where(
                PasswordResetToken.token_hash == hash_token(expiring_token)
            )
        )
        expiring_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        session.commit()
    expect(
        client.post(
            "/auth/verify-reset-token",
            json={"token": expiring_token},
        ),
        400,
        "expired reset token rejected on verify",
    )
    expect(
        client.post(
            "/auth/reset-password",
            json={"token": expiring_token, "new_password": "AnotherPass5!"},
        ),
        400,
        "expired reset token rejected on reset",
    )
finally:
    email_service.get_email_provider = original_get_email_provider

# Rate-limit 429 enforcement, expired bucket cleanup, and forwarded header ignorance.
rate_limit._BUCKETS.clear()
rate_limit._BUCKETS["auth:refresh:198.51.100.10"] = deque(
    [time.monotonic() - rate_limit.AUTH_RATE_WINDOW_SECONDS - 5]
)
rate_limit._LAST_CLEANUP_AT = 0.0
for attempt in range(rate_limit.AUTH_RATE_LIMIT):
    resp = client.post(
        "/auth/refresh",
        headers={"X-Forwarded-For": f"203.0.113.{attempt + 1}"},
        json={"refresh_token": "invalid-refresh-token-value-123456"},
    )
    if resp.status_code != 401:
        raise AssertionError(
            f"Expected 401 before rate limit at attempt {attempt + 1}, got {resp.status_code}"
        )
check(
    "rate limit allows up to configured limit",
    "auth:refresh:198.51.100.10" not in rate_limit._BUCKETS,
)
rate_limited_resp = client.post(
    "/auth/refresh",
    headers={"X-Forwarded-For": "203.0.113.250"},
    json={"refresh_token": "invalid-refresh-token-value-123456"},
)
rate_limited_body = expect(
    rate_limited_resp,
    429,
    "rate limit 429 enforcement ignoring forwarded headers",
)
check(
    "rate limit error code",
    rate_limited_body["detail"]["code"] == "rate_limit_exceeded",
)
check(
    "rate limit sets Retry-After header",
    int(rate_limited_resp.headers.get("Retry-After", "0")) >= 1,
)
rate_limit._BUCKETS.clear()

print(f"api_checks_passed={len(checks)}")
for check_name in checks:
    print(f"PASS {check_name}")
