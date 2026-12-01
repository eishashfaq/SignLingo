import math
import os
from pathlib import Path
from typing import Optional, Tuple, Union

import cv2

MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024
MAX_PROCESSING_FRAMES = 384

ALLOWED_EXTENSIONS = {
    ".mp4",
    ".avi",
    ".mov",
    ".mkv",
    ".webm",
}

MIN_FPS = 0.01
MAX_FPS = 240.0
MAX_FRAME_COUNT = 10_000_000

EXTENSION_NOTE = (
    "Extension approval does not guarantee codec compatibility; "
    "OpenCV must successfully open and decode the file."
)


def _validate_path(video_path: Union[str, os.PathLike]) -> Path:
    if not isinstance(video_path, (str, os.PathLike)):
        raise TypeError("video_path must be a string or path-like object")

    raw_path = os.fspath(video_path)

    if not isinstance(raw_path, str):
        raise TypeError("video_path must resolve to a string path")

    if not raw_path:
        raise ValueError("video_path must not be empty")

    return Path(raw_path)


def _validate_file(path: Path) -> int:
    if not path.exists():
        raise FileNotFoundError(f"Video file does not exist: {path}")

    if not path.is_file():
        raise ValueError(f"Video path is not a regular file: {path}")

    size_bytes = path.stat().st_size

    if size_bytes == 0:
        raise ValueError(f"Video file is empty: {path}")

    if size_bytes > MAX_FILE_SIZE_BYTES:
        raise ValueError(
            f"Video file exceeds maximum size of {MAX_FILE_SIZE_BYTES} bytes: "
            f"{size_bytes} bytes"
        )

    return size_bytes


def _validate_extension(path: Path) -> str:
    extension = path.suffix.lower()

    if extension not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ValueError(
            f"Unsupported video extension '{extension}'. Allowed extensions: {allowed}. "
            f"{EXTENSION_NOTE}"
        )

    return extension


def _read_property(capture: cv2.VideoCapture, property_id: int) -> float:
    try:
        value = float(capture.get(property_id))
    except Exception as exc:
        raise ValueError(f"Unable to read OpenCV video property {property_id}") from exc

    return value


def _validate_frame_metadata(
    capture: cv2.VideoCapture,
) -> Tuple[int, int, float, Optional[int], bool]:
    width_raw = _read_property(capture, cv2.CAP_PROP_FRAME_WIDTH)
    height_raw = _read_property(capture, cv2.CAP_PROP_FRAME_HEIGHT)
    fps = _read_property(capture, cv2.CAP_PROP_FPS)
    frame_count_raw = _read_property(capture, cv2.CAP_PROP_FRAME_COUNT)

    if not math.isfinite(width_raw) or width_raw <= 0:
        raise ValueError(f"Invalid video width reported by OpenCV: {width_raw}")

    if not math.isfinite(height_raw) or height_raw <= 0:
        raise ValueError(f"Invalid video height reported by OpenCV: {height_raw}")

    width = int(width_raw)
    height = int(height_raw)

    if width <= 0 or height <= 0:
        raise ValueError(f"Invalid video dimensions: width={width}, height={height}")

    if not math.isfinite(fps) or fps < MIN_FPS or fps > MAX_FPS:
        raise ValueError(
            f"Invalid video FPS: {fps}. Expected a finite value between "
            f"{MIN_FPS} and {MAX_FPS}."
        )

    frame_count: Optional[int] = None
    frame_count_reliable = False

    if math.isfinite(frame_count_raw) and frame_count_raw >= 1:
        if frame_count_raw > MAX_FRAME_COUNT:
            raise ValueError(
                f"Unreasonable frame count reported by OpenCV: {frame_count_raw}"
            )

        frame_count = int(frame_count_raw)
        frame_count_reliable = True

    return width, height, fps, frame_count, frame_count_reliable


def _decode_first_frame(capture: cv2.VideoCapture, path: Path) -> None:
    try:
        success, frame = capture.read()
    except Exception as exc:
        raise ValueError(f"OpenCV failed while decoding video: {path}") from exc

    if not success or frame is None:
        raise ValueError(f"Video contains no decodable frames: {path}")

    if not hasattr(frame, "shape") or len(frame.shape) < 2:
        raise ValueError(f"OpenCV returned an invalid first frame: {path}")

    decoded_height, decoded_width = frame.shape[:2]

    if decoded_width <= 0 or decoded_height <= 0:
        raise ValueError(f"OpenCV returned an empty first frame: {path}")


def validate_video_file(video_path: Union[str, os.PathLike]) -> dict:
    """
    Validate an uploaded video file before landmark extraction.

    The file is never modified, trimmed, or re-encoded. This function only
    checks file-level constraints, OpenCV readability, and basic metadata.
    OpenCV may still fail on codecs that report a supported extension but are
    not installed or decodable in the current environment.

    Returns:
        dict: Metadata describing the validated video.

    Raises:
        TypeError: If video_path is not a string or path-like object.
        FileNotFoundError: If the file does not exist.
        ValueError: If the extension, size, readability, or metadata is invalid.
    """
    path = _validate_path(video_path)
    size_bytes = _validate_file(path)
    _validate_extension(path)

    capture = cv2.VideoCapture(str(path))

    try:
        if not capture.isOpened():
            raise ValueError(
                f"Unable to open video with OpenCV: {path}. {EXTENSION_NOTE}"
            )

        width, height, fps, frame_count, frame_count_reliable = _validate_frame_metadata(
            capture
        )
        _decode_first_frame(capture, path)

        duration_seconds: Optional[float] = None

        if frame_count is not None:
            duration_seconds = frame_count / fps

        return {
            "valid": True,
            "filename": path.name,
            "size_bytes": int(size_bytes),
            "width": int(width),
            "height": int(height),
            "fps": float(fps),
            "frame_count": int(frame_count) if frame_count is not None else None,
            "duration_seconds": (
                float(duration_seconds) if duration_seconds is not None else None
            ),
            "frame_count_reliable": bool(frame_count_reliable),
            "duration_reliable": bool(frame_count_reliable),
            "max_processing_frames": int(MAX_PROCESSING_FRAMES),
            "processing_note": (
                f"Landmark extraction will process at most {MAX_PROCESSING_FRAMES} "
                "frames; the original file is not modified."
            ),
        }
    finally:
        capture.release()
