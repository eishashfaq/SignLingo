
def get_translation_status():
    """
    Return the actual availability of SignLingo translation features.

    Sign-to-Text:
        Uses the backend TFLite ASL recognition model.
        Supports isolated ASL word recognition.

    Text-to-Sign:
        Uses ASL video assets stored in the frontend.
        Video playback does not require a backend translation engine.
    """

    return {
        "text_to_sign": True,
        "sign_to_text": True,
        "language": "American Sign Language",
        "recognition_type": "Isolated ASL word recognition",
        "vocabulary_size": 250,
        "text_to_sign_source": "Frontend ASL video assets",
        "sign_to_text_source": "Backend TFLite ASL recognition model",
        "message": (
            "Text-to-Sign videos and Sign-to-Text ASL word recognition "
            "are available."
        )
    }
