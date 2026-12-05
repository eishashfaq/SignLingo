
def get_core_translation_status():
    """
    Return honest translation availability for the lightweight Core API.

    Text-to-Sign is available through frontend ASL video assets.
    Sign-to-Text recognition is unavailable until the ML service is deployed.
    """

    return {
        "text_to_sign": True,
        "sign_to_text": False,
        "recognition_available": False,
        "language": "American Sign Language",
        "recognition_type": "Isolated ASL word recognition",
        "vocabulary_size": 250,
        "text_to_sign_source": "Frontend ASL video assets",
        "sign_to_text_source": "Not deployed in Core API",
        "message": (
            "Text-to-Sign videos are available in the mobile app. "
            "Sign-to-Text recognition is unavailable until the ML recognition "
            "service is deployed."
        ),
    }


def get_translation_status():
    """
    Return the actual availability of SignLingo translation features for the
    full backend (which includes the ML recognition service).
    """

    return {
        "text_to_sign": True,
        "sign_to_text": True,
        "recognition_available": True,
        "language": "American Sign Language",
        "recognition_type": "Isolated ASL word recognition",
        "vocabulary_size": 250,
        "text_to_sign_source": "Frontend ASL video assets",
        "sign_to_text_source": "Backend TFLite ASL recognition model",
        "message": (
            "Text-to-Sign videos and Sign-to-Text ASL word recognition "
            "are available."
        ),
    }
