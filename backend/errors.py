from __future__ import annotations

from typing import Optional

from fastapi import HTTPException


def api_error(
    status_code: int,
    code: str,
    message: str,
    *,
    headers: Optional[dict[str, str]] = None,
) -> HTTPException:
    """Build a consistent API error with a machine-readable code."""

    return HTTPException(
        status_code=status_code,
        detail={"code": code, "message": message},
        headers=headers,
    )


def authentication_error(
    message: str = "Authentication is required.",
    code: str = "authentication_required",
) -> HTTPException:
    return api_error(
        401,
        code,
        message,
        headers={"WWW-Authenticate": "Bearer"},
    )
