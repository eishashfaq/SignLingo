"""Live PostgreSQL integration verification for SignLingo.

Run against an accessible PostgreSQL server configured via SIGNLINGO_DATABASE_URL:
    SIGNLINGO_DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/signlingo \
    python -B -m tests.run_postgres_tests
"""

from __future__ import annotations

import os
import sys
import uuid
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select, text

from config import get_database_url
from db import get_engine, get_session_factory
from db_models import User
import main


def _assert(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def main_verify() -> None:
    database_url = os.getenv("SIGNLINGO_DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError(
            "SIGNLINGO_DATABASE_URL is not set. Configure a live PostgreSQL "
            "connection URL before running PostgreSQL integration tests."
        )

    validated_url = get_database_url()
    engine = get_engine()

    try:
        with engine.connect() as conn:
            version = conn.execute(text("SELECT version()")).scalar_one()
            print(f"Connected to PostgreSQL: {version}")
    except Exception as exc:
        raise RuntimeError(
            f"Unable to connect to PostgreSQL at configured SIGNLINGO_DATABASE_URL: {exc}"
        ) from exc

    alembic_cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "migrations"))
    command.upgrade(alembic_cfg, "head")
    print("Alembic upgrade head completed on live PostgreSQL.")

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
        print(f"All PostgreSQL live integration checks passed for {validated_url.split('@')[-1]}.")
    finally:
        if created_user_id is not None:
            with SessionLocal() as session:
                user_row = session.scalar(select(User).where(User.id == created_user_id))
                if user_row is not None:
                    session.delete(user_row)
                    session.commit()


if __name__ == "__main__":
    main_verify()
