"""SQLAlchemy database setup and session dependency.

Database connections are created only when the application requests them via
``get_db`` or engine/session helpers. Importing this module must not connect to
PostgreSQL.
"""

from __future__ import annotations

from typing import Generator

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from config import get_database_url

_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


class Base(DeclarativeBase):
    """Declarative base for SQLAlchemy models."""


def _build_engine(database_url: str) -> Engine:
    """Create an engine with conservative pooling for a small VPS."""

    return create_engine(
        database_url,
        connect_args={"prepare_threshold": None},
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=5,
        pool_timeout=30,
        pool_recycle=1800,
    )


def get_engine() -> Engine:
    """Return the shared engine, creating it on first use."""

    global _engine

    if _engine is None:
        _engine = _build_engine(get_database_url())

    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return the shared session factory, creating it on first use."""

    global _SessionLocal

    if _SessionLocal is None:
        _SessionLocal = sessionmaker(
            bind=get_engine(),
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
            class_=Session,
        )

    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency that yields a DB session and always closes it."""

    session_factory = get_session_factory()
    db = session_factory()

    try:
        yield db
    finally:
        db.close()
