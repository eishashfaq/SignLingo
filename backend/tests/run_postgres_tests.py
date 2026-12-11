"""Live PostgreSQL integration verification for SignLingo.

SAFETY: This suite must only run against an explicitly approved local test DB.
It refuses to use SIGNLINGO_DATABASE_URL and requires SIGNLINGO_TEST_DATABASE_URL
plus SIGNLINGO_ALLOW_POSTGRES_TESTS=YES.

Run only against a disposable local PostgreSQL test database:
    SIGNLINGO_ALLOW_POSTGRES_TESTS=YES \
    SIGNLINGO_TEST_DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/signlingo_test \
    python -B -m tests.run_postgres_tests
"""

from __future__ import annotations

import os
import sys
import uuid
from pathlib import Path
from urllib.parse import urlsplit

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select, text


def _assert(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def _safety_error(message: str) -> RuntimeError:
    return RuntimeError(f"REFUSING TO RUN POSTGRES TESTS: {message}")


def _validated_test_database_url() -> str:
    """Validate and return the only allowed PostgreSQL test target.

    Validation happens before engine creation, DB connection, or Alembic.
    """
    allow = os.getenv("SIGNLINGO_ALLOW_POSTGRES_TESTS", "").strip()
    if allow != "YES":
        raise _safety_error(
            "Set SIGNLINGO_ALLOW_POSTGRES_TESTS=YES to explicitly opt in. "
            "This suite is never allowed to run implicitly."
        )

    # Never use SIGNLINGO_DATABASE_URL (may point to Neon/production).
    prod_url = os.getenv("SIGNLINGO_DATABASE_URL")
    if prod_url:
        # Do not print or inspect the value; require it to be absent to avoid ambiguity.
        raise _safety_error(
            "SIGNLINGO_DATABASE_URL is set. Unset it and use SIGNLINGO_TEST_DATABASE_URL "
            "for a separate local test database to prevent accidental production use."
        )

    raw_url = os.getenv("SIGNLINGO_TEST_DATABASE_URL", "").strip()
    if not raw_url:
        raise _safety_error(
            "SIGNLINGO_TEST_DATABASE_URL is required. "
            "SIGNLINGO_DATABASE_URL is not accepted by this safety-guarded test suite."
        )

    parsed = urlsplit(raw_url)
    scheme = (parsed.scheme or "").lower()
    allowed_schemes = {"postgresql", "postgresql+psycopg", "postgres"}
    if scheme not in allowed_schemes:
        raise _safety_error(
            "SIGNLINGO_TEST_DATABASE_URL must be a PostgreSQL URL "
            "(postgresql+psycopg://... or postgresql://...)."
        )

    hostname = (parsed.hostname or "").strip().lower()
    allowed_hosts = {"localhost", "127.0.0.1", "::1"}
    if hostname not in allowed_hosts:
        raise _safety_error(
            "SIGNLINGO_TEST_DATABASE_URL host must be a local loopback host "
            "(localhost, 127.0.0.1, or ::1). Remote/cloud databases (including Neon, "
            "Render, Supabase) are rejected."
        )

    db_name = (parsed.path or "").lstrip("/").strip()
    if not db_name:
        raise _safety_error(
            "SIGNLINGO_TEST_DATABASE_URL must include a database name."
        )
    if "test" not in db_name.lower():
        raise _safety_error(
            "SIGNLINGO_TEST_DATABASE_URL database name must contain 'test' "
            "(case-insensitive) to avoid non-test databases."
        )

    if not parsed.username or not parsed.password:
        # Require explicit credentials to avoid accidental local default DB surprises.
        raise _safety_error(
            "SIGNLINGO_TEST_DATABASE_URL must include explicit username and password."
        )

    return raw_url


def main_verify() -> None:
    test_database_url = _validated_test_database_url()

    # Force the app/db config to use ONLY the validated test URL.
    # This prevents fallback to SIGNLINGO_DATABASE_URL inside config/db helpers.
    os.environ["SIGNLINGO_TEST_DATABASE_URL"] = test_database_url
    os.environ["SIGNLINGO_DATABASE_URL"] = test_database_url
    os.environ.setdefault("SIGNLINGO_ENV", "development")

    # Import config/db/app only after safety validation and test-URL selection.
    from config import get_database_url
    from db import get_engine, get_session_factory
    from db_models import User
    import main

    validated_url = get_database_url()
    engine = get_engine()

    try:
        with engine.connect() as conn:
            version = conn.execute(text("SELECT version()")).scalar_one()
            print(f"Connected to PostgreSQL (local test DB): {version}")
    except Exception as exc:
        raise RuntimeError(
            "Unable to connect to the configured local test PostgreSQL database."
        ) from exc

    alembic_cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "migrations"))
    command.upgrade(alembic_cfg, "head")
    print("Alembic upgrade head completed on local test PostgreSQL.")

    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    expected_tables = {
        "users",
        "profiles",
        "favorites",
        "history",
        "refresh_tokens",
        "password_reset_tokens",
        "alembic_version",
    }
    missing = expected_tables - tables
    _assert(not missing, f"Missing expected PostgreSQL tables: {sorted(missing)}")

    refresh_indexes = {idx["name"] for idx in inspector.get_indexes("refresh_tokens")}
    _assert(
        "ix_refresh_tokens_family_id" in refresh_indexes,
        "Missing ix_refresh_tokens_family_id index",
    )

    test_email = f"pg-verify-{uuid.uuid4().hex[:12]}@example.com"
    password = "StrongPgPass1!"
    SessionLocal = get_session_factory()
    client = TestClient(main.app)

    created_user_id: uuid.UUID | None = None
    try:
        reg = client.post(
            "/auth/register",
            json={
                "full_name": "PostgreSQL Verifier",
                "email": test_email.upper(),
                "password": password,
            },
        )
        _assert(reg.status_code == 201, f"Register failed: {reg.status_code} {reg.text}")
        tokens = reg.json()

        me = client.get(
            "/users/me",
            headers={"Authorization": f"Bearer {tokens['access_token']}"},
        )
        _assert(me.status_code == 200, f"GET /users/me failed: {me.status_code}")
        created_user_id = uuid.UUID(me.json()["id"])

        # Refresh rotation + FOR UPDATE locking on PostgreSQL + reuse detection.
        rotated = client.post(
            "/auth/refresh",
            json={"refresh_token": tokens["refresh_token"]},
        )
        _assert(rotated.status_code == 200, f"Refresh failed: {rotated.status_code}")
        new_tokens = rotated.json()

        reused = client.post(
            "/auth/refresh",
            json={"refresh_token": tokens["refresh_token"]},
        )
        _assert(
            reused.status_code == 401
            and reused.json()["detail"]["code"] == "refresh_token_reuse_detected",
            f"Expected reuse detection 401, got {reused.status_code} {reused.text}",
        )

        # Login again and test profile, favorites, JSONB history, logout.
        login_resp = client.post(
            "/auth/login",
            json={"email": test_email, "password": password},
        )
        _assert(login_resp.status_code == 200, f"Login failed: {login_resp.status_code}")
        active_tokens = login_resp.json()
        headers = {"Authorization": f"Bearer {active_tokens['access_token']}"}

        fav = client.post("/favorites", headers=headers, json={"sign_label": "Hello"})
        _assert(fav.status_code == 201, f"Favorite create failed: {fav.status_code}")

        hist = client.post(
            "/history",
            headers=headers,
            json={
                "event_type": "isolated_asl_recognition",
                "result_label": "Hello",
                "confidence": 0.9123,
                "metadata": {"source": "postgres_test", "nested": {"ok": True}},
            },
        )
        _assert(hist.status_code == 201, f"History JSONB create failed: {hist.status_code}")
        _assert(
            hist.json()["metadata"]["nested"]["ok"] is True,
            "JSONB metadata round-trip mismatch",
        )

        logout_resp = client.post(
            "/auth/logout",
            headers=headers,
            json={"refresh_token": active_tokens["refresh_token"]},
        )
        _assert(logout_resp.status_code == 204, f"Logout failed: {logout_resp.status_code}")
        print("All PostgreSQL live integration checks passed on the local test database.")
    finally:
        if created_user_id is not None:
            with SessionLocal() as session:
                user_row = session.scalar(select(User).where(User.id == created_user_id))
                if user_row is not None:
                    session.delete(user_row)
                    session.commit()


if __name__ == "__main__":
    main_verify()
