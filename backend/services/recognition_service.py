
import logging

from services.model_service import get_default_service

logger = logging.getLogger(__name__)


def get_recognition_status():
    base_status = {
        "model": "Kaggle ASL Signs TFLite",
        "language": "American Sign Language",
    }

    try:
        service = get_default_service()
    except Exception:
        logger.exception("Recognition model is not initialized")
        return {
            **base_status,
            "ready": False,
            "message": "ASL recognition model is not initialized. Check the server logs.",
        }

    return {
        **base_status,
        "ready": True,
        "message": "ASL recognition model is loaded and ready.",
        "vocabulary_size": len(service.index_to_label),
        "recognition_type": "Isolated ASL word recognition",
    }
