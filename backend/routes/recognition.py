import inspect
import logging
import tempfile
import threading
from pathlib import Path
from typing import Annotated, Optional

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/recognition",
    tags=["Sign Recognition"]
)

MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024
READ_CHUNK_BYTES = 1024 * 1024

# CPU-heavy recognition work is serialized to match the single-worker VPS plan
# and to avoid oversubscribing CPU/RAM with parallel MediaPipe instances.
RECOGNITION_PIPELINE_SEMAPHORE = threading.BoundedSemaphore(1)

ALLOWED_EXTENSIONS = {
    ".mp4",
    ".avi",
    ".mov",
    ".mkv",
    ".webm",
}

EXTENSION_NOTE = (
    "Extension approval does not guarantee codec compatibility; "
    "OpenCV must successfully open and decode the file."
)

LIMITATIONS = [
    "This model recognizes isolated ASL words from a fixed 250-word vocabulary.",
    "It does not perform continuous ASL sentence translation.",
    "Raw model scores are not calibrated probabilities.",
]


@router.get("/status")
def recognition_status():
    from services.recognition_service import get_recognition_status

    return {
        "service": "Sign Recognition",
        **get_recognition_status(),
    }


def _display_filename(filename: Optional[str]) -> str:
    if not filename:
        return "upload"

    name = Path(filename.replace("\\", "/")).name
    return name or "upload"


def _upload_extension(filename: str) -> str:
    extension = Path(filename).suffix.lower()

    if extension not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported video extension '{extension}'. "
                f"Allowed extensions: {allowed}. {EXTENSION_NOTE}"
            ),
        )

    return extension


async def _close_upload(upload: UploadFile) -> None:
    close = getattr(upload, "close", None)

    if close is None:
        return

    try:
        result = close()

        if inspect.isawaitable(result):
            await result
    except Exception:
        logger.warning("Failed to close uploaded file", exc_info=True)


def _delete_temp_file(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError:
        logger.warning("Failed to delete temporary upload", exc_info=True)


async def _save_upload_bounded(upload: UploadFile, destination) -> int:
    total_bytes = 0

    while True:
        chunk = await upload.read(READ_CHUNK_BYTES)

        if not chunk:
            break

        total_bytes += len(chunk)

        if total_bytes > MAX_UPLOAD_SIZE_BYTES:
            raise HTTPException(
                status_code=413,
                detail=(
                    "Uploaded video exceeds the maximum size of "
                    f"{MAX_UPLOAD_SIZE_BYTES} bytes."
                ),
            )

        destination.write(chunk)

    return total_bytes


def _load_pipeline():
    from services.landmark_extractor import extract_landmarks_from_video
    from services.model_service import predict_from_landmarks
    from services.video_validator import validate_video_file

    return validate_video_file, extract_landmarks_from_video, predict_from_landmarks


def _validate_video(path: Path) -> dict:
    validate_video_file, _, _ = _load_pipeline()

    try:
        metadata = validate_video_file(path)
    except (FileNotFoundError, TypeError, ValueError) as exc:
        logger.warning("Video validation failed: %s", exc)
        raise HTTPException(
            status_code=400,
            detail="Invalid or unreadable video. Check the format, codec, and metadata.",
        ) from exc
    except Exception:
        logger.exception("Unexpected video validation failure")
        raise HTTPException(
            status_code=500,
            detail="Video validation failed.",
        )

    if not isinstance(metadata, dict):
        raise RuntimeError("Video validator returned an invalid metadata structure")

    return metadata


def _extract_landmarks(path: Path):
    _, extract_landmarks_from_video, _ = _load_pipeline()

    try:
        landmarks = extract_landmarks_from_video(path)
    except (FileNotFoundError, TypeError, ValueError) as exc:
        logger.warning("Landmark extraction failed: %s", exc)
        raise HTTPException(
            status_code=400,
            detail="Unable to extract landmarks from the uploaded video.",
        ) from exc
    except Exception:
        logger.exception("Unexpected landmark extraction failure")
        raise HTTPException(
            status_code=500,
            detail="Landmark extraction failed.",
        )

    return landmarks


def _predict(landmarks) -> dict:
    _, _, predict_from_landmarks = _load_pipeline()

    try:
        prediction = predict_from_landmarks(landmarks)
    except Exception:
        logger.exception("ASL model inference failed")
        raise HTTPException(
            status_code=500,
            detail="Recognition model inference failed.",
        )

    if not isinstance(prediction, dict):
        raise RuntimeError("Model service returned an invalid prediction structure")

    return prediction


def _run_recognition_pipeline(path: Path):
    with RECOGNITION_PIPELINE_SEMAPHORE:
        metadata = _validate_video(path)
        landmarks = _extract_landmarks(path)
        prediction = _predict(landmarks)

    return metadata, landmarks, prediction


def _processed_frame_count(landmarks) -> int:
    shape = getattr(landmarks, "shape", None)

    if not isinstance(shape, tuple) or not shape:
        raise RuntimeError("Landmark extractor returned an invalid array")

    try:
        count = int(shape[0])
    except (TypeError, ValueError) as exc:
        raise RuntimeError("Landmark extractor returned an invalid frame count") from exc

    if count < 1:
        raise RuntimeError("Landmark extractor returned no frames")

    return count


def _normalized_top_predictions(prediction: dict):
    entries = prediction.get("top_predictions")

    if not isinstance(entries, (list, tuple)):
        raise RuntimeError("Model service returned invalid top predictions")

    normalized = []

    for entry in entries:
        if not isinstance(entry, dict):
            raise RuntimeError("Model service returned an invalid top prediction")

        word = entry.get("word")
        class_index = entry.get("class_index")
        score = entry.get("score")

        if not isinstance(word, str) or not isinstance(class_index, int):
            raise RuntimeError("Model service returned invalid top prediction fields")

        normalized.append(
            {
                "word": word,
                "class_index": class_index,
                "score": float(score),
            }
        )

    return normalized


def _raw_score(prediction: dict, top_predictions) -> Optional[float]:
    class_index = prediction.get("class_index")
    scores = prediction.get("scores")

    if isinstance(scores, (list, tuple)) and isinstance(class_index, int):
        if 0 <= class_index < len(scores):
            return float(scores[class_index])

    if top_predictions and top_predictions[0]["class_index"] == class_index:
        return float(top_predictions[0]["score"])

    return None


def _build_response(filename: str, metadata: dict, landmarks, prediction: dict) -> dict:
    word = prediction.get("word")
    class_index = prediction.get("class_index")

    if not isinstance(word, str) or not isinstance(class_index, int):
        raise RuntimeError("Model service returned an invalid prediction")

    top_predictions = _normalized_top_predictions(prediction)

    return {
        "success": True,
        "message": "Recognition completed",
        "prediction": {
            "word": word,
            "class_index": class_index,
            "raw_score": _raw_score(prediction, top_predictions),
            "score_type": "raw uncalibrated model score",
        },
        "top_predictions": top_predictions,
        "video": {
            "filename": filename,
            "width": metadata.get("width"),
            "height": metadata.get("height"),
            "fps": metadata.get("fps"),
            "frame_count": metadata.get("frame_count"),
            "duration_seconds": metadata.get("duration_seconds"),
            "processed_frames": _processed_frame_count(landmarks),
        },
        "limitations": LIMITATIONS,
    }


@router.post("/predict")
async def predict_video(
    file: Annotated[Optional[UploadFile], File()] = None,
) -> dict:
    if file is None:
        raise HTTPException(status_code=400, detail="A video upload is required.")

    display_name = _display_filename(file.filename)
    temp_path: Optional[Path] = None

    try:
        try:
            extension = _upload_extension(display_name)

            with tempfile.NamedTemporaryFile(
                mode="wb",
                prefix="signlingo_upload_",
                suffix=extension,
                delete=False,
            ) as destination:
                temp_path = Path(destination.name)
                bytes_read = await _save_upload_bounded(file, destination)

            if bytes_read == 0:
                raise HTTPException(
                    status_code=400,
                    detail="Uploaded video is empty.",
                )

            metadata, landmarks, prediction = await run_in_threadpool(
                _run_recognition_pipeline,
                temp_path,
            )

            return _build_response(display_name, metadata, landmarks, prediction)
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unexpected recognition request failure")
            raise HTTPException(
                status_code=500,
                detail="Recognition request failed.",
            )
    finally:
        if temp_path is not None:
            _delete_temp_file(temp_path)

        await _close_upload(file)
