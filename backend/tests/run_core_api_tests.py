from __future__ import annotations

import os
import sys
import tempfile
import uuid
from datetime import timedelta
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
os.environ.pop("SIGNLINGO_DB_POOL_SIZE", None)
os.environ.pop("SIGNLINGO_DB_MAX_OVERFLOW", None)
os.environ.pop("SIGNLINGO_DB_POOL_TIMEOUT_SECONDS", None)
os.environ.pop("SIGNLINGO_DB_POOL_RECYCLE_SECONDS", None)

FORBIDDEN_MODULE_PREFIXES = (
    "tensorflow",
    "mediapipe",
    "cv2",
    "services.model_service",
    "services.landmark_extractor",
    "services.video_validator",
    "services.recognition_service",
    "routes.recognition",
)


def _assert_no_forbidden_ml_imports() -> list[str]:
    # Import the core app after env is set and before DB overrides.
    import main_core  # noqa: F401

    loaded = sorted(
        name
        for name in sys.modules
        if any(
            name == prefix or name.startswith(prefix + ".")
            for prefix in FORBIDDEN_MODULE_PREFIXES
        )
    )
    if loaded:
        raise AssertionError(
            "Core app imported forbidden ML modules: " + ", ".join(loaded)
        )
    return ["import safety: no ML modules loaded by main_core"]


checks = _assert_no_forbidden_ml_imports()

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main_core
from config import get_database_pool_settings
from db import get_db
from db_models import Base, User
from services.token_service import create_access_token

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


main_core.app.dependency_overrides[get_db] = override_get_db
client = TestClient(main_core.app)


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


def auth_headers(access_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {access_token}"}


def create_user(*, email: str, full_name: str = "Core User", is_active: bool = True) -> User:
    with TestingSessionLocal() as session:
        user = User(
            full_name=full_name,
            email=email.lower(),
            password_hash="not-used-by-core-tests",
            is_active=is_active,
            email_verified=True,
        )
        session.add(user)
        session.commit()
        session.refresh(user)
        return user


# Conservative DB pool defaults (Render Free friendly) without env overrides.
pool = get_database_pool_settings()
check("db pool default size is 1", pool.pool_size == 1)
check("db pool default max_overflow is 1", pool.max_overflow == 1)
check("db pool default timeout is 15", pool.pool_timeout_seconds == 15)
check("db pool default recycle is 1800", pool.pool_recycle_seconds == 1800)

# Core health endpoints.
home = expect(client.get("/"), 200, "core home endpoint")
check("core home status running", home["status"] == "running")
health = expect(client.get("/health"), 200, "core health endpoint")
check("core health status healthy", health["status"] == "healthy")
check("core health application name", health["application"] == "SignLingo")

# Translation status is honest: text-to-sign available, sign-to-text unavailable.
translation = expect(client.get("/translation/status"), 200, "core translation status")
check("core translation service name", translation["service"] == "SignLingo Translation")
check("core translation text_to_sign true", translation["text_to_sign"] is True)
check("core translation sign_to_text false", translation["sign_to_text"] is False)
check(
    "core translation recognition_available false",
    translation["recognition_available"] is False,
)
check(
    "core translation does not claim deployed ML source",
    "Not deployed" in translation["sign_to_text_source"],
)
check(
    "core translation message mentions unavailable recognition",
    "unavailable" in translation["message"].lower(),
)

# Recognition status is honest and does not require auth.
recognition_status = expect(
    client.get("/recognition/status"),
    200,
    "core recognition status",
)
check("core recognition ready false", recognition_status["ready"] is False)
check("core recognition service name", recognition_status["service"] == "Sign Recognition")
check(
    "core recognition message mentions not deployed",
    "not deployed" in recognition_status["message"].lower(),
)

# Recognition predict: auth required first.
missing_predict = expect(
    client.post("/recognition/predict"),
    401,
    "core recognition predict missing auth rejected",
)
check(
    "core recognition missing auth code",
    missing_predict["detail"]["code"] == "authentication_required",
)

invalid_predict = expect(
    client.post(
        "/recognition/predict",
        headers=auth_headers("not-a-jwt"),
    ),
    401,
    "core recognition predict invalid token rejected",
)
check(
    "core recognition invalid token code",
    invalid_predict["detail"]["code"] == "invalid_access_token",
)

# Authenticated predict returns structured 503 and does not require a video file.
user = create_user(email="coreuser@example.com", full_name="Core User")
access = create_access_token(user.id)
predict_unavailable = client.post(
    "/recognition/predict",
    headers=auth_headers(access),
)
predict_body = expect(
    predict_unavailable,
    503,
    "core recognition predict unavailable for authenticated user",
)
check(
    "core recognition unavailable code",
    predict_body["detail"]["code"] == "recognition_unavailable",
)
check(
    "core recognition unavailable message",
    "not deployed" in predict_body["detail"]["message"].lower(),
)

# Authenticated predict with a multipart file also returns 503 (no processing/saving).
predict_with_file = client.post(
    "/recognition/predict",
    headers=auth_headers(access),
    files={"file": ("clip.mp4", b"fake-video-bytes", "video/mp4")},
)
predict_with_file_body = expect(
    predict_with_file,
    503,
    "core recognition predict unavailable even when file is sent",
)
check(
    "core recognition unavailable code with file",
    predict_with_file_body["detail"]["code"] == "recognition_unavailable",
)

# Expired token rejected.
expired = create_access_token(user.id, expires_delta=timedelta(seconds=-1))
expect(
    client.post("/recognition/predict", headers=auth_headers(expired)),
    401,
    "core recognition expired token rejected",
)

# Unknown/inactive user token rejected.
unknown_user_token = create_access_token(uuid.uuid4())
expect(
    client.post("/recognition/predict", headers=auth_headers(unknown_user_token)),
    401,
    "core recognition unknown user rejected",
)

inactive_user = create_user(email="inactive-core@example.com", full_name="Inactive Core", is_active=False)
inactive_token = create_access_token(inactive_user.id)
expect(
    client.post("/recognition/predict", headers=auth_headers(inactive_token)),
    401,
    "core recognition inactive user rejected",
)

# Auth-only routes are not mounted in Core API.
expect(client.post("/auth/login", json={"email": "x@example.com", "password": "nope"}), 404, "core does not expose auth login")
expect(client.get("/users/me", headers=auth_headers(access)), 404, "core does not expose users me")

# Protected core endpoints require auth.
expect(client.get("/favorites"), 401, "core favorites requires auth")
expect(client.get("/history"), 401, "core history requires auth")

# Favorites CRUD works with valid JWT.
created_favorite = expect(
    client.post("/favorites", headers=auth_headers(access), json={"sign_label": "Hello"}),
    201,
    "core create favorite",
)
check("core favorite label", created_favorite["sign_label"] == "Hello")
favorite_list = expect(
    client.get("/favorites", headers=auth_headers(access)),
    200,
    "core list favorites",
)
check("core favorites total", favorite_list["total"] == 1)
expect(
    client.delete(f"/favorites/{created_favorite['id']}", headers=auth_headers(access)),
    204,
    "core delete favorite",
)
empty_favorites = expect(client.get("/favorites", headers=auth_headers(access)), 200, "core favorites empty after delete")
check("core favorites empty total", empty_favorites["total"] == 0)

# History CRUD works with valid JWT.
created_history = expect(
    client.post(
        "/history",
        headers=auth_headers(access),
        json={
            "event_type": "text_to_sign",
            "result_label": "Thank you",
            "metadata": {"source": "core-test"},
        },
    ),
    201,
    "core create history",
)
check("core history result label", created_history["result_label"] == "Thank you")
history_list = expect(client.get("/history", headers=auth_headers(access)), 200, "core list history")
check("core history total", history_list["total"] == 1)
expect(
    client.delete(f"/history/{created_history['id']}", headers=auth_headers(access)),
    204,
    "core delete history item",
)
clear = expect(client.delete("/history", headers=auth_headers(access)), 200, "core clear history")
check("core clear history deleted count", clear["deleted"] == 0)

# No temp upload files created by unavailable predict endpoint.
tmp_before = set(Path(tempfile.gettempdir()).glob("signlingo_upload_*"))
client.post(
    "/recognition/predict",
    headers=auth_headers(access),
    files={"file": ("clip.mp4", b"fake-video-bytes", "video/mp4")},
)
tmp_after = set(Path(tempfile.gettempdir()).glob("signlingo_upload_*"))
check("core predict unavailable leaves no signlingo temp uploads", tmp_before == tmp_after)

print(f"core_api_checks_passed={len(checks)}")
for name in checks:
    print(f"PASS {name}")
