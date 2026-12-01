
from fastapi import APIRouter

from services.translation_service import get_translation_status

router = APIRouter(
    prefix="/translation",
    tags=["Translation"]
)


@router.get("/status")
def translation_status():
    return {
        "service": "SignLingo Translation",
        "supported_features": [
            "Text to Sign",
            "Sign to Text"
        ],
        **get_translation_status()
    }
