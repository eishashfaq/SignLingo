import os
from typing import Union

import cv2
import mediapipe as mp
import numpy as np

MAX_FRAMES = 384
ROWS_PER_FRAME = 543

FACE_LANDMARK_COUNT = 468
LEFT_HAND_LANDMARK_COUNT = 21
POSE_LANDMARK_COUNT = 33
RIGHT_HAND_LANDMARK_COUNT = 21

FACE_START = 0
LEFT_HAND_START = FACE_START + FACE_LANDMARK_COUNT
POSE_START = LEFT_HAND_START + LEFT_HAND_LANDMARK_COUNT
RIGHT_HAND_START = POSE_START + POSE_LANDMARK_COUNT


def _validate_video_path(video_path: Union[str, os.PathLike]) -> str:
    if not isinstance(video_path, (str, os.PathLike)):
        raise TypeError("video_path must be a string or path-like object")

    path = os.fspath(video_path)

    if not isinstance(path, str):
        raise TypeError("video_path must resolve to a string path")

    if not path:
        raise ValueError("video_path must not be empty")

    if not os.path.exists(path):
        raise FileNotFoundError(f"Video file does not exist: {path}")

    if not os.path.isfile(path):
        raise ValueError(f"Video path is not a file: {path}")

    return path


def _copy_landmark_group(
    target_row: np.ndarray,
    start_index: int,
    landmark_list,
    expected_count: int,
) -> bool:
    if landmark_list is None:
        return False

    available = min(expected_count, len(landmark_list.landmark))

    for offset in range(available):
        landmark = landmark_list.landmark[offset]
        target_row[start_index + offset, 0] = landmark.x
        target_row[start_index + offset, 1] = landmark.y
        target_row[start_index + offset, 2] = landmark.z

    return available > 0


def extract_landmarks_from_video(video_path: Union[str, os.PathLike]) -> np.ndarray:
    """
    Extract legacy MediaPipe Holistic landmarks from a video file.

    Returns a float32 array with shape [T, 543, 3], where T is the number of
    decoded frames capped at 384. Landmark rows are ordered as:

        0..467    face mesh
        468..488  left hand
        489..521  pose
        522..542  right hand

    Missing landmark groups remain NaN. MediaPipe pose visibility is ignored.
    The model's own preprocessing is intentionally not applied here.

    Raises:
        TypeError: If video_path is not a string or path-like object.
        FileNotFoundError: If the video file does not exist.
        ValueError: If the video is unreadable, empty, or has no detectable
            MediaPipe Holistic landmarks.
    """
    path = _validate_video_path(video_path)

    cap = cv2.VideoCapture(path)

    try:
        if not cap.isOpened():
            raise ValueError(f"Unable to open video file: {path}")

        holistic = mp.solutions.holistic.Holistic(
            static_image_mode=False,
            model_complexity=1,
            smooth_landmarks=True,
            enable_segmentation=False,
            refine_face_landmarks=False,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )

        try:
            frames = []
            detected_any = False

            while len(frames) < MAX_FRAMES:
                success, frame = cap.read()

                if not success or frame is None:
                    break

                frame.flags.writeable = False
                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                results = holistic.process(rgb_frame)

                row = np.full((ROWS_PER_FRAME, 3), np.nan, dtype=np.float32)

                detected_any |= _copy_landmark_group(
                    row,
                    FACE_START,
                    results.face_landmarks,
                    FACE_LANDMARK_COUNT,
                )
                detected_any |= _copy_landmark_group(
                    row,
                    LEFT_HAND_START,
                    results.left_hand_landmarks,
                    LEFT_HAND_LANDMARK_COUNT,
                )
                detected_any |= _copy_landmark_group(
                    row,
                    POSE_START,
                    results.pose_landmarks,
                    POSE_LANDMARK_COUNT,
                )
                detected_any |= _copy_landmark_group(
                    row,
                    RIGHT_HAND_START,
                    results.right_hand_landmarks,
                    RIGHT_HAND_LANDMARK_COUNT,
                )

                frames.append(row)

            if not frames:
                raise ValueError(f"Video contains no readable frames: {path}")

            if not detected_any:
                raise ValueError(
                    f"No MediaPipe Holistic landmarks were detected in video: {path}"
                )

            return np.stack(frames).astype(np.float32, copy=False)
        finally:
            holistic.close()
    finally:
        cap.release()
