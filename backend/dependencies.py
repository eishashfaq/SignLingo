from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from db import get_db
from db_models.user import User
from errors import authentication_error
from services.token_service import AccessTokenError, decode_access_token

_bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(_bearer_scheme),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise authentication_error()

    try:
        user_id = decode_access_token(credentials.credentials)
    except AccessTokenError as exc:
        raise authentication_error(
            "Invalid or expired access token.",
            "invalid_access_token",
        ) from exc

    user = db.get(User, user_id)

    if user is None or not user.is_active:
        raise authentication_error(
            "Invalid or expired access token.",
            "invalid_access_token",
        )

    return user
