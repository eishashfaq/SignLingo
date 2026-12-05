from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from db_models.user import User
from dependencies import get_current_user
from errors import api_error

router = APIRouter(
    prefix="/recognition",
    tags=["Sign Recognition"],
)

# Keep auth scheme explicit so /predict always authenticates before returning
# the unavailable response (no video is read or stored).
_bearer_scheme = HTTPBearer(auto_error=False)


@router.get("/status")
def recognition_status():
    return {
        "service": "Sign Recognition",
        "model": "Kaggle ASL Signs TFLite",
        "language": "American Sign Language",
        "ready": False,
        "recognition_type": "Isolated ASL word recognition",
        "vocabulary_size": 250,
        "message": (
            "Sign recognition is unavailable in this deployment. "
            "The ML recognition service is not deployed."
        ),
    }


@router.post("/predict")
def predict_sign(
    _credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(_bearer_scheme),
    ],
    _current_user: Annotated[User, Depends(get_current_user)],
):
    # Auth is enforced by get_current_user. The video is intentionally not
    # accepted/read/saved because the ML service is not deployed in Core API.
    raise api_error(
        503,
        "recognition_unavailable",
        "Sign recognition is temporarily unavailable because the ML recognition service is not deployed.",
    )
