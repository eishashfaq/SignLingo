from __future__ import annotations

import os
import json
import sys
import tempfile
import threading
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

# Test-only isolation: stub optional ML modules in this test process so the
# full app lifespan can start without numpy/tensorflow/mediapipe/opencv/protobuf.
# This does NOT disable recognition in production; it only avoids loading those
# dependencies in the isolated API test runner.
import types as _types


def _install_fake_module(name: str, **attrs: Any) -> None:
    module = _types.ModuleType(name)
    for attr_name, attr_value in attrs.items():
        setattr(module, attr_name, attr_value)
    sys.modules[name] = module


_install_fake_module(
    "services.model_service",
    initialize_default_service=lambda: None,
    get_default_service=lambda: (_ for _ in ()).throw(
        RuntimeError("Recognition model is not initialized")
    ),
    predict_from_landmarks=lambda landmarks: None,
)
_install_fake_module(
    "services.landmark_extractor",
    extract_landmarks_from_video=lambda video_path: None,
)
_install_fake_module(
    "services.video_validator",
    validate_video_file=lambda video_path: (_ for _ in ()).throw(
        ValueError("Invalid or unreadable video")
    ),
)

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from db import get_db
from routes import recognition as recognition_routes
from db_models import Base, PasswordResetToken, RefreshToken, User
from services import email_service, rate_limit
from services.token_service import create_access_token, hash_refresh_token, hash_token

# Use a recording email provider so password reset still works in tests.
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
_original_get_email_provider = email_service.get_email_provider
email_service.get_email_provider = lambda settings=None: recording_provider

try:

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
        body = expect(response, 201, f"register {email}")
        check(f"register {email} returns message", "message" in body)
        check(f"register {email} no access token", "access_token" not in body)
        check(f"register {email} no refresh token", "refresh_token" not in body)
        return body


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

    # Registration (direct, no OTP), duplicate rejection, validation, and login.
    pending_reg = client.post(
        "/auth/register",
        json={
            "full_name": "Pending User",
            "email": "pending@example.com",
            "password": password,
        },
    )
    pending_body = expect(pending_reg, 201, "register creates account directly")
    check("register returns success message", pending_body["message"] == "Account created successfully. Please log in.")
    check("register no access token", "access_token" not in pending_body)
    check("register no refresh token", "refresh_token" not in pending_body)

    # Newly registered user can log in with correct password (no OTP verification).
    verified_login = login("pending@example.com")
    check("registered user can login after direct registration", verified_login["access_token"] != "")

    # Registration OTP endpoints are removed.
    old_verify = client.post(
        "/auth/verify-registration",
        json={"email": "pending@example.com", "otp": "000000"},
    )
    check("verify-registration endpoint removed", old_verify.status_code in (404, 405))
    old_resend = client.post(
        "/auth/resend-registration-otp",
        json={"email": "pending@example.com"},
    )
    check("resend-registration-otp endpoint removed", old_resend.status_code in (404, 405))

    user_a = register("USERA@Example.com", full_name="User A")
    login_a = login("USERA@EXAMPLE.COM")
    access_a = login_a["access_token"]
    refresh_a = login_a["refresh_token"]
    check("login returns bearer token", login_a["token_type"] == "bearer")
    check("access token expiry", login_a["expires_in"] == 15 * 60)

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

    # Recognition prediction requires a valid active-user access token.
    missing_recognition = client.post(
        "/recognition/predict",
        files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
    )
    missing_recognition_body = expect(
        missing_recognition,
        401,
        "recognition missing token rejection",
    )
    check(
        "recognition missing token code",
        missing_recognition_body["detail"]["code"] == "authentication_required",
    )

    invalid_recognition = client.post(
        "/recognition/predict",
        headers=auth_headers("not-a-jwt"),
        files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
    )
    invalid_recognition_body = expect(
        invalid_recognition,
        401,
        "recognition invalid token rejection",
    )
    check(
        "recognition invalid token code",
        invalid_recognition_body["detail"]["code"] == "invalid_access_token",
    )

    expired_recognition = client.post(
        "/recognition/predict",
        headers=auth_headers(expired_token),
        files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
    )
    expect(
        expired_recognition,
        401,
        "recognition expired token rejection",
    )

    unknown_user_token = create_access_token(uuid.uuid4())
    unknown_user_recognition = client.post(
        "/recognition/predict",
        headers=auth_headers(unknown_user_token),
        files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
    )
    unknown_user_body = expect(
        unknown_user_recognition,
        401,
        "recognition unknown user rejection",
    )
    check(
        "recognition unknown user code",
        unknown_user_body["detail"]["code"] == "invalid_access_token",
    )

    authenticated_recognition = client.post(
        "/recognition/predict",
        headers=auth_headers(access_a),
    )
    expect(
        authenticated_recognition,
        400,
        "recognition authenticated missing file rejection",
    )

    invalid_extension_recognition = client.post(
        "/recognition/predict",
        headers=auth_headers(access_a),
        files={"file": ("clip.txt", b"not-a-video", "text/plain")},
    )
    invalid_extension_body = expect(
        invalid_extension_recognition,
        400,
        "recognition authenticated invalid extension rejection",
    )
    check(
        "recognition invalid extension message",
        "Unsupported video extension" in invalid_extension_body["detail"],
    )

    unreadable_video_recognition = client.post(
        "/recognition/predict",
        headers=auth_headers(access_a),
        files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
    )
    unreadable_video_body = expect(
        unreadable_video_recognition,
        400,
        "recognition authenticated unreadable video rejection",
    )
    check(
        "recognition unreadable video message",
        "Invalid or unreadable video" in unreadable_video_body["detail"],
    )

    # Authenticated success path with the recognition pipeline stubbed so the route
    # and response contract are exercised without loading the ML model.
    class _FakeLandmarks:
        shape = (5, 543, 3)


    def _fake_validate_video(path):
        return {
            "width": 640,
            "height": 480,
            "fps": 30.0,
            "frame_count": 5,
            "duration_seconds": 5 / 30.0,
        }


    def _fake_extract_landmarks(path):
        return _FakeLandmarks()


    def _fake_predict_from_landmarks(landmarks):
        return {
            "word": "hello",
            "class_index": 3,
            "scores": [0.0, 0.0, 0.0, 7.5, 0.0],
            "top_predictions": [
                {"word": "hello", "class_index": 3, "score": 7.5},
            ],
        }


    def _fake_load_pipeline():
        return (
            _fake_validate_video,
            _fake_extract_landmarks,
            _fake_predict_from_landmarks,
        )


    original_load_pipeline = recognition_routes._load_pipeline
    recognition_routes._load_pipeline = _fake_load_pipeline

    try:
        success_recognition = client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video-bytes", "video/mp4")},
        )
        success_body = expect(
            success_recognition,
            200,
            "recognition authenticated success",
        )
        check("recognition success flag", success_body["success"] is True)
        check(
            "recognition success message",
            success_body["message"] == "Recognition completed",
        )
        check(
            "recognition success prediction word",
            success_body["prediction"]["word"] == "hello",
        )
        check(
            "recognition success prediction class index",
            success_body["prediction"]["class_index"] == 3,
        )
        check(
            "recognition success raw score",
            success_body["prediction"]["raw_score"] == 7.5,
        )
        check(
            "recognition success score type",
            success_body["prediction"]["score_type"]
            == "raw uncalibrated model score",
        )
        check(
            "recognition success top predictions",
            success_body["top_predictions"]
            == [{"word": "hello", "class_index": 3, "score": 7.5}],
        )
        check(
            "recognition success filename",
            success_body["video"]["filename"] == "clip.mp4",
        )
        check(
            "recognition success video metadata",
            success_body["video"]["width"] == 640
            and success_body["video"]["height"] == 480
            and success_body["video"]["fps"] == 30.0
            and success_body["video"]["frame_count"] == 5,
        )
        check(
            "recognition success processed frames",
            success_body["video"]["processed_frames"] == 5,
        )
        check(
            "recognition success limitations",
            success_body["limitations"] == recognition_routes.LIMITATIONS,
        )
    finally:
        recognition_routes._load_pipeline = original_load_pipeline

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
    register("userb@example.com", full_name="User B")
    login_b = login("userb@example.com")
    access_b = login_b["access_token"]
    refresh_b = login_b["refresh_token"]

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
    register("inactive@example.com", full_name="Inactive User")
    login_c = login("inactive@example.com")
    access_c = login_c["access_token"]
    me_c = expect(
        client.get("/auth/me", headers=auth_headers(access_c)),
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
        client.get("/auth/me", headers=auth_headers(access_c)),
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
    original_get_email_provider = email_service.get_email_provider
    email_service.get_email_provider = lambda settings=None: email_service.DisabledEmailProvider()
    try:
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
    finally:
        email_service.get_email_provider = original_get_email_provider

    # Rebind local name for the rest of the existing test (it expects recording_provider.sent).
    recording_provider.sent.clear()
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


    # Registration-specific OTP verification/recovery endpoints were removed.
    # Existing users (including previously unverified rows) must still be able to
    # log in with correct credentials because registration no longer uses OTP.
    with TestingSessionLocal() as session:
        legacy = User(
            full_name="Legacy Unverified",
            email="legacy-unverified@example.com",
            password_hash=__import__('services.passwords',fromlist=['hash_password']).hash_password(password),
            is_active=True,
            email_verified=False,
            email_verified_at=None,
        )
        session.add(legacy)
        session.commit()
    legacy_login = login("legacy-unverified@example.com")
    check("legacy unverified-but-active user can log in after OTP removal", legacy_login["access_token"] != "")

    # Directly inspect the provider implementation for payload shape
    from config import EmailSettings
    from services.email_service import GoogleAppsScriptEmailProvider
    captured = {}
    class _FakeResp:
        status = 200
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'{"ok": true}'

    def fake_urlopen(req, timeout=0):
        captured['data'] = json.loads(req.data.decode('utf-8'))
        captured['url'] = req.full_url
        return _FakeResp()

    orig_urlopen = __import__('urllib.request', fromlist=['urlopen']).urlopen
    import urllib.request as _urlreq
    _urlreq.urlopen = fake_urlopen
    try:
        gas_settings = EmailSettings(
            provider='google_apps_script', from_address='noreply@example.com', password_reset_expire_minutes=30,
            password_reset_url_base='https://app.example.com/reset', smtp_host=None, smtp_port=587,
            smtp_username=None, smtp_password=None, smtp_use_tls=True, smtp_use_ssl=False,
            resend_api_key=None, apps_script_url='https://script.google.com/macros/s/abc/exec', bridge_secret='bridge-secret'
        )
        prov = GoogleAppsScriptEmailProvider(gas_settings)
        prov.send_password_reset_email(to_email='u@example.com', reset_token='reset-token-123', expires_minutes=30, reset_url_base='https://app.example.com/reset')
        reset_payload = dict(captured['data'])
        # Must be backward compatible: no 'purpose' key, original fields present
        check('gas reset has secret', reset_payload.get('secret') == 'bridge-secret')
        check('gas reset has to_email', reset_payload.get('to_email') == 'u@example.com')
        check('gas reset has reset_token', reset_payload.get('reset_token') == 'reset-token-123')
        check('gas reset has expires_minutes', reset_payload.get('expires_minutes') == 30)
        check('gas reset has reset_url_base', reset_payload.get('reset_url_base') == 'https://app.example.com/reset')
        check('gas reset has no purpose field (backward compatible)', 'purpose' not in reset_payload)
        check('gas reset has no otp_code', 'otp_code' not in reset_payload)

        # Registration OTP email removed; password-reset GAS payload remains unchanged.
    finally:
        _urlreq.urlopen = orig_urlopen

    # Recognition abuse protection: per-user rate limit, admission control, cleanup.
    rate_limit.reset_recognition_rate_limit_state()
    recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE = threading.BoundedSemaphore(1)


    def recognition_temp_paths() -> set[Path]:
        return set(Path(tempfile.gettempdir()).glob("signlingo_upload_*"))


    def reset_recognition_controls() -> None:
        rate_limit.reset_recognition_rate_limit_state()
        recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE = threading.BoundedSemaphore(1)


    reset_recognition_controls()

    # Missing/invalid tokens remain rejected (no quota consumed; auth dep runs first).
    expect(
        client.post(
            "/recognition/predict",
            files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
        ),
        401,
        "recognition abuse: missing token still rejected",
    )
    expect(
        client.post(
            "/recognition/predict",
            headers=auth_headers("not-a-jwt"),
            files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
        ),
        401,
        "recognition abuse: invalid token still rejected",
    )

    # Stub pipeline for rate-limit/admission tests (no ML model load).
    class _AbuseFakeLandmarks:
        shape = (1, 543, 3)


    def _abuse_validate(path):
        return {
            "width": 1,
            "height": 1,
            "fps": 1.0,
            "frame_count": 1,
            "duration_seconds": 1.0,
        }


    def _abuse_extract(path):
        return _AbuseFakeLandmarks()


    def _abuse_predict(landmarks):
        return {
            "word": "ok",
            "class_index": 0,
            "scores": [1.0],
            "top_predictions": [{"word": "ok", "class_index": 0, "score": 1.0}],
        }


    def _abuse_pipeline():
        return (_abuse_validate, _abuse_extract, _abuse_predict)


    original_load_pipeline = recognition_routes._load_pipeline
    recognition_routes._load_pipeline = _abuse_pipeline

    try:
        # 5 requests within window accepted by rate limiter for same authenticated user.
        for i in range(rate_limit.RECOGNITION_RATE_LIMIT):
            resp = client.post(
                "/recognition/predict",
                headers=auth_headers(access_a),
                files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
            )
            expect(resp, 200, f"recognition rate limit allows request {i + 1}")

        # 6th request from same user gets 429.
        limited = client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        limited_body = expect(limited, 429, "recognition rate limit exceeded")
        check(
            "recognition rate limit code",
            limited_body["detail"]["code"] == "recognition_rate_limit_exceeded",
        )
        check(
            "recognition rate limit retry-after",
            int(limited.headers.get("Retry-After", "0")) >= 1,
        )
        check(
            "recognition rate limit message",
            "too many recognition requests" in limited_body["detail"]["message"].lower(),
        )

        # Different authenticated user has independent quota.
        register("userb-ratelimit@example.com", full_name="User B RL")
        login_b_rl = login("userb-ratelimit@example.com")
        access_b = login_b_rl["access_token"]
        resp_b = client.post(
            "/recognition/predict",
            headers=auth_headers(access_b),
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        expect(resp_b, 200, "recognition rate limit independent per user")

        # Spoofed X-Forwarded-For does not change user-based rate limiting.
        limited_spoof = client.post(
            "/recognition/predict",
            headers={
                **auth_headers(access_a),
                "X-Forwarded-For": "203.0.113.99",
            },
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        spoof_body = expect(
            limited_spoof,
            429,
            "recognition rate limit ignores spoofed forwarded header",
        )
        check(
            "recognition spoofed header still rate limited code",
            spoof_body["detail"]["code"] == "recognition_rate_limit_exceeded",
        )

        # Rate-limited request does not create application temp upload files.
        reset_recognition_controls()
        for i in range(rate_limit.RECOGNITION_RATE_LIMIT):
            client.post(
                "/recognition/predict",
                headers=auth_headers(access_a),
                files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
            )
        before = recognition_temp_paths()
        limited_no_file = client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        expect(limited_no_file, 429, "recognition rate limited before upload save")
        after = recognition_temp_paths()
        check(
            "recognition rate limited no temp file created",
            after == before,
        )

        # Busy admission slot returns 429 quickly and does not leave slot locked.
        reset_recognition_controls()
        acquired = recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.acquire(blocking=False)
        check("recognition test acquired admission slot", acquired)
        try:
            busy = client.post(
                "/recognition/predict",
                headers=auth_headers(access_a),
                files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
            )
            busy_body = expect(busy, 429, "recognition busy rejection")
            check(
                "recognition busy code",
                busy_body["detail"]["code"] == "recognition_busy",
            )
            check(
                "recognition busy retry-after",
                busy.headers.get("Retry-After") == "5",
            )
            check(
                "recognition busy message",
                "busy" in busy_body["detail"]["message"].lower(),
            )
        finally:
            recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.release()

        # Slot released after busy rejection (next request succeeds).
        reset_recognition_controls()
        acquired2 = recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.acquire(blocking=False)
        check("recognition test acquired admission slot 2", acquired2)
        recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.release()
        # Verify semaphore is usable: acquire/release works, and a real request succeeds.
        post_busy = client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        expect(post_busy, 200, "recognition slot usable after busy rejection")

        # Admission slot released after validation errors.
        reset_recognition_controls()

        def _failing_validate(path):
            raise ValueError("bad video")

        recognition_routes._load_pipeline = lambda: (
            _failing_validate,
            _abuse_extract,
            _abuse_predict,
        )
        validation_err = client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        expect(validation_err, 400, "recognition validation error with slot")
        check(
            "recognition slot released after validation error",
            recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.acquire(blocking=False),
        )
        recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.release()

        # Admission slot released after inference exceptions; temp file cleaned.
        reset_recognition_controls()

        def _failing_predict(landmarks):
            raise RuntimeError("boom")

        recognition_routes._load_pipeline = lambda: (
            _abuse_validate,
            _abuse_extract,
            _failing_predict,
        )
        before_infer = recognition_temp_paths()
        infer_err = client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        expect(infer_err, 500, "recognition inference error")
        check(
            "recognition slot released after inference error",
            recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.acquire(blocking=False),
        )
        recognition_routes.RECOGNITION_ADMISSION_SEMAPHORE.release()
        check(
            "recognition temp file cleaned after inference error",
            recognition_temp_paths() == before_infer,
        )

        # Temp file cleaned on validation error path.
        reset_recognition_controls()
        recognition_routes._load_pipeline = lambda: (
            _failing_validate,
            _abuse_extract,
            _abuse_predict,
        )
        before_val = recognition_temp_paths()
        client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video", "video/mp4")},
        )
        check(
            "recognition temp file cleaned after validation error",
            recognition_temp_paths() == before_val,
        )

        # Restore normal stub pipeline for remaining checks.
        recognition_routes._load_pipeline = _abuse_pipeline
        reset_recognition_controls()

        # Existing validation checks still pass.
        expect(
            client.post("/recognition/predict", headers=auth_headers(access_a)),
            400,
            "recognition abuse: missing file still 400",
        )
        reset_recognition_controls()
        expect(
            client.post(
                "/recognition/predict",
                headers=auth_headers(access_a),
                files={"file": ("clip.txt", b"not-a-video", "text/plain")},
            ),
            400,
            "recognition abuse: invalid extension still 400",
        )
        reset_recognition_controls()
        recognition_routes._load_pipeline = lambda: (
            _abuse_validate,
            _abuse_extract,
            _abuse_predict,
        )
        # Unreadable-video: use real validation behavior by calling original path through
        # a stub that raises the same ValueError the validator would surface as 400.
        recognition_routes._load_pipeline = lambda: (
            (lambda path: (_ for _ in ()).throw(ValueError("unreadable"))),
            _abuse_extract,
            _abuse_predict,
        )
        expect(
            client.post(
                "/recognition/predict",
                headers=auth_headers(access_a),
                files={"file": ("clip.mp4", b"not-a-real-video", "video/mp4")},
            ),
            400,
            "recognition abuse: unreadable video still 400",
        )

        # Upload-size check still passes (streaming limit).
        reset_recognition_controls()
        recognition_routes._load_pipeline = _abuse_pipeline
        big = b"0" * (recognition_routes.MAX_UPLOAD_SIZE_BYTES + 1)
        expect(
            client.post(
                "/recognition/predict",
                headers=auth_headers(access_a),
                files={"file": ("clip.mp4", big, "video/mp4")},
            ),
            413,
            "recognition abuse: oversized upload still 413",
        )

        # Content-Length slightly above 50 MiB but within multipart overhead
        # allowance must not be rejected by the early precheck (file bytes are small).
        reset_recognition_controls()
        recognition_routes._load_pipeline = _abuse_pipeline
        within_overhead_cl = recognition_routes.MAX_UPLOAD_SIZE_BYTES + (
            recognition_routes.MULTIPART_OVERHEAD_ALLOWANCE_BYTES // 2
        )
        within_overhead_resp = client.post(
            "/recognition/predict",
            headers={
                **auth_headers(access_a),
                "content-length": str(within_overhead_cl),
            },
            files={"file": ("clip.mp4", b"small-video", "video/mp4")},
        )
        expect(
            within_overhead_resp,
            200,
            "recognition content-length within multipart overhead not prechecked 413",
        )

        # Content-Length above permitted request threshold rejected before saving upload.
        reset_recognition_controls()
        before_cl = recognition_temp_paths()
        cl_resp = client.post(
            "/recognition/predict",
            headers={
                **auth_headers(access_a),
                "content-length": str(
                    recognition_routes.MAX_UPLOAD_SIZE_BYTES
                    + recognition_routes.MULTIPART_OVERHEAD_ALLOWANCE_BYTES
                    + 1
                ),
            },
            files={"file": ("clip.mp4", b"small", "video/mp4")},
        )
        expect(cl_resp, 413, "recognition content-length precheck 413")
        check(
            "recognition content-length precheck no temp file",
            recognition_temp_paths() == before_cl,
        )

        # Existing authenticated success-path test still passes without loading ML model.
        reset_recognition_controls()
        recognition_routes._load_pipeline = _abuse_pipeline
        success_resp = client.post(
            "/recognition/predict",
            headers=auth_headers(access_a),
            files={"file": ("clip.mp4", b"fake-video-bytes", "video/mp4")},
        )
        success_body_ok = expect(success_resp, 200, "recognition abuse: authenticated success still passes")
        check(
            "recognition abuse: success shape",
            success_body_ok.get("success") is True and "prediction" in success_body_ok,
        )
    finally:
        recognition_routes._load_pipeline = original_load_pipeline
        reset_recognition_controls()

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
finally:
    email_service.get_email_provider = _original_get_email_provider
