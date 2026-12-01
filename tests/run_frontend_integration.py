"""Start a temporary FastAPI instance and run frontend integration tests."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BACKEND_ROOT = PROJECT_ROOT / "backend"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

os.environ["SIGNLINGO_ENV"] = "development"
os.environ["SIGNLINGO_JWT_SECRET"] = (
    "signlingo-test-only-secret-at-least-thirty-two-characters"
)
os.environ.pop("SIGNLINGO_DATABASE_URL", None)

from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import uvicorn

import main
from db import get_db
from db_models import Base


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def main_run() -> int:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _register_sqlite_btrim(dbapi_connection, _connection_record):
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
    port = _free_port()

    config = uvicorn.Config(
        main.app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    health_url = f"http://127.0.0.1:{port}/health"
    ready = False
    for _ in range(120):
        try:
            with urllib.request.urlopen(health_url, timeout=1) as resp:
                if resp.status == 200:
                    ready = True
                    break
        except Exception:
            time.sleep(0.25)

    if not ready:
        server.should_exit = True
        thread.join(timeout=5)
        raise RuntimeError("Temporary FastAPI server did not become healthy in time.")

    try:
        env = dict(os.environ)
        env["SIGNLINGO_TEST_API_URL"] = f"http://127.0.0.1:{port}"
        result = subprocess.run(
            ["node", str(PROJECT_ROOT / "tests" / "frontend_integration_test.cjs")],
            cwd=str(PROJECT_ROOT),
            env=env,
            check=False,
        )
        return int(result.returncode)
    finally:
        server.should_exit = True
        thread.join(timeout=5)


if __name__ == "__main__":
    raise SystemExit(main_run())
