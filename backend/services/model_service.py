import json
import logging
import threading
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import tensorflow as tf

logger = logging.getLogger(__name__)

NUM_LABELS = 250
ROWS_PER_FRAME = 543
COORDINATES_PER_LANDMARK = 3
MAX_FRAMES = 384

MODEL_FILE_NAME = "model.tflite"
LABEL_MAP_FILE_NAME = "sign_to_prediction_index_map.json"

SIGNATURE_NAME = "serving_default"
INPUT_NAME = "inputs"
OUTPUT_NAME = "outputs"

SERVICE_DIR = Path(__file__).resolve().parent
BACKEND_DIR = SERVICE_DIR.parent
MODEL_DIR = BACKEND_DIR / "models" / "kaggle-asl-signs-1st-place"
DEFAULT_MODEL_PATH = MODEL_DIR / MODEL_FILE_NAME
DEFAULT_LABEL_MAP_PATH = MODEL_DIR / LABEL_MAP_FILE_NAME


class ASLModelService:
    def __init__(
        self,
        model_path: Path = DEFAULT_MODEL_PATH,
        label_map_path: Path = DEFAULT_LABEL_MAP_PATH,
    ):
        self.model_path = Path(model_path).resolve()
        self.label_map_path = Path(label_map_path).resolve()
        self._lock = threading.Lock()

        self.label_to_index = self._load_label_map(self.label_map_path)
        self.index_to_label = {
            index: word for word, index in self.label_to_index.items()
        }

        self.interpreter = self._load_interpreter(self.model_path)
        self._input_index = self._validate_input_details()
        self._output_index = self._validate_output_details()
        self._validate_signature()

    @staticmethod
    def _load_label_map(label_map_path: Path) -> Dict[str, int]:
        if not label_map_path.is_file():
            raise FileNotFoundError(f"Label map file does not exist: {label_map_path}")

        try:
            with label_map_path.open("r", encoding="utf-8") as file:
                raw_map = json.load(file)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON in label map: {label_map_path}") from exc

        if not isinstance(raw_map, dict):
            raise ValueError("Label map must be a JSON object")

        if len(raw_map) != NUM_LABELS:
            raise ValueError(
                f"Label map must contain exactly {NUM_LABELS} labels, got {len(raw_map)}"
            )

        label_to_index: Dict[str, int] = {}

        for word, index in raw_map.items():
            if not isinstance(word, str) or not word:
                raise ValueError("Every label map key must be a non-empty string")

            if isinstance(index, bool) or not isinstance(index, int):
                raise ValueError(f"Label index for '{word}' must be an integer")

            if index < 0 or index >= NUM_LABELS:
                raise ValueError(
                    f"Label index for '{word}' must be in 0..{NUM_LABELS - 1}, got {index}"
                )

            if index in label_to_index.values():
                raise ValueError(f"Duplicate label index found: {index}")

            label_to_index[word] = index

        indices = set(label_to_index.values())
        expected_indices = set(range(NUM_LABELS))

        if indices != expected_indices:
            missing = sorted(expected_indices - indices)
            unexpected = sorted(indices - expected_indices)
            raise ValueError(
                f"Label indices must cover 0..{NUM_LABELS - 1}; "
                f"missing={missing}, unexpected={unexpected}"
            )

        return label_to_index

    @staticmethod
    def _load_interpreter(model_path: Path) -> tf.lite.Interpreter:
        if not model_path.is_file():
            raise FileNotFoundError(f"TFLite model file does not exist: {model_path}")

        try:
            interpreter = tf.lite.Interpreter(model_path=str(model_path))
            interpreter.allocate_tensors()
        except Exception as exc:
            raise RuntimeError(f"Failed to load TFLite model: {model_path}") from exc

        return interpreter

    def _validate_input_details(self) -> int:
        input_details = self.interpreter.get_input_details()

        if len(input_details) != 1:
            raise RuntimeError(
                f"Expected exactly one model input, got {len(input_details)}"
            )

        detail = input_details[0]

        if detail["dtype"] != np.float32:
            raise RuntimeError(f"Expected float32 model input, got {detail['dtype']}")

        shape = [int(dimension) for dimension in detail["shape"]]

        if len(shape) not in (3, 4):
            raise RuntimeError(f"Unsupported model input rank: {len(shape)}")

        if shape[-2:] != [ROWS_PER_FRAME, COORDINATES_PER_LANDMARK]:
            raise RuntimeError(
                f"Expected model input trailing shape "
                f"[{ROWS_PER_FRAME}, {COORDINATES_PER_LANDMARK}], got {shape[-2:]}"
            )

        return int(detail["index"])

    def _validate_output_details(self) -> int:
        output_details = self.interpreter.get_output_details()

        if len(output_details) != 1:
            raise RuntimeError(
                f"Expected exactly one model output, got {len(output_details)}"
            )

        detail = output_details[0]

        if detail["dtype"] != np.float32:
            raise RuntimeError(f"Expected float32 model output, got {detail['dtype']}")

        shape = [int(dimension) for dimension in detail["shape"]]

        if shape[-1] != NUM_LABELS:
            raise RuntimeError(
                f"Expected model output last dimension {NUM_LABELS}, got {shape[-1]}"
            )

        return int(detail["index"])

    def _validate_signature(self) -> None:
        signatures = self.interpreter.get_signature_list()

        if SIGNATURE_NAME not in signatures:
            raise RuntimeError(f"Model has no '{SIGNATURE_NAME}' signature")

        signature = signatures[SIGNATURE_NAME]

        if list(signature["inputs"]) != [INPUT_NAME]:
            raise RuntimeError(
                f"Expected signature input '{INPUT_NAME}', got {signature['inputs']}"
            )

        if list(signature["outputs"]) != [OUTPUT_NAME]:
            raise RuntimeError(
                f"Expected signature output '{OUTPUT_NAME}', got {signature['outputs']}"
            )

    @staticmethod
    def _validate_landmarks(landmarks) -> np.ndarray:
        if not isinstance(landmarks, np.ndarray):
            raise TypeError("landmarks must be a NumPy array")

        if landmarks.ndim != 3:
            raise ValueError(
                "landmarks must have shape [T, 543, 3]; "
                f"got ndim={landmarks.ndim}, shape={landmarks.shape}"
            )

        if landmarks.shape[1] != ROWS_PER_FRAME:
            raise ValueError(
                f"landmarks must contain {ROWS_PER_FRAME} rows per frame, "
                f"got {landmarks.shape[1]}"
            )

        if landmarks.shape[2] != COORDINATES_PER_LANDMARK:
            raise ValueError(
                f"landmarks must contain {COORDINATES_PER_LANDMARK} coordinates, "
                f"got {landmarks.shape[2]}"
            )

        frame_count = int(landmarks.shape[0])

        if frame_count < 1:
            raise ValueError("landmarks must contain at least one frame")

        if frame_count > MAX_FRAMES:
            raise ValueError(
                f"landmarks must contain at most {MAX_FRAMES} frames, got {frame_count}"
            )

        if np.iscomplexobj(landmarks):
            raise ValueError("landmarks must contain real-valued coordinates")

        try:
            converted = landmarks.astype(np.float32, copy=False)
        except (TypeError, ValueError) as exc:
            raise ValueError("landmarks must be convertible to float32") from exc

        if not np.isfinite(converted).any():
            raise ValueError("landmarks must contain at least one finite coordinate")

        return converted

    def _target_input_shape(self, frame_count: int) -> tuple:
        input_detail = self.interpreter.get_input_details()[0]
        shape = [int(dimension) for dimension in input_detail["shape"]]

        if len(shape) == 3:
            return (frame_count, ROWS_PER_FRAME, COORDINATES_PER_LANDMARK)

        return (1, frame_count, ROWS_PER_FRAME, COORDINATES_PER_LANDMARK)

    def _resize_if_needed(self, target_shape: tuple) -> None:
        current_shape = tuple(
            int(dimension)
            for dimension in self.interpreter.get_input_details()[0]["shape"]
        )

        if current_shape == target_shape:
            return

        try:
            self.interpreter.resize_tensor_input(
                self._input_index,
                target_shape,
                strict=True,
            )
            self.interpreter.allocate_tensors()
        except Exception as exc:
            raise RuntimeError(
                f"Failed to resize TFLite input to {target_shape}"
            ) from exc

    def predict(self, landmarks) -> Dict[str, object]:
        validated = self._validate_landmarks(landmarks)
        frame_count = int(validated.shape[0])

        with self._lock:
            target_shape = self._target_input_shape(frame_count)
            self._resize_if_needed(target_shape)

            # This converted model exposes a rank-3 input [T, 543, 3] and expands
            # it to [1, T, 543, 3] internally. If an interpreter exposes a rank-4
            # input, add the batch dimension explicitly.
            if len(target_shape) == 4:
                runtime_input = validated[np.newaxis, ...]
            else:
                runtime_input = validated

            signature_runner = self.interpreter.get_signature_runner(SIGNATURE_NAME)

            try:
                raw_output = signature_runner(inputs=runtime_input)[OUTPUT_NAME]
            except Exception as exc:
                raise RuntimeError("TFLite inference failed") from exc

            scores_array = np.asarray(raw_output, dtype=np.float32).reshape(-1)

            if scores_array.size != NUM_LABELS:
                raise RuntimeError(
                    f"Expected {NUM_LABELS} output scores, got {scores_array.size}"
                )

            if not np.isfinite(scores_array).all():
                raise RuntimeError("Model output contains non-finite scores")

            scores = [float(score) for score in scores_array]
            ranked_indices = np.argsort(-scores_array)

            top_predictions: List[Dict[str, object]] = []
            for class_index in ranked_indices[:5]:
                index = int(class_index)
                top_predictions.append(
                    {
                        "word": self.index_to_label[index],
                        "class_index": index,
                        "score": float(scores_array[index]),
                    }
                )

            predicted_index = top_predictions[0]["class_index"]

            return {
                "word": top_predictions[0]["word"],
                "class_index": predicted_index,
                "scores": scores,
                "top_predictions": top_predictions,
                "vocabulary_size": NUM_LABELS,
                "score_kind": "raw uncalibrated model scores",
                "warning": (
                    "Raw model scores are not calibrated probabilities. "
                    "This model recognizes isolated ASL words only."
                ),
            }


_default_service: Optional[ASLModelService] = None
_default_service_lock = threading.Lock()


def initialize_default_service() -> ASLModelService:
    """Create the process-wide model service once, or return the existing one."""
    global _default_service

    if _default_service is None:
        with _default_service_lock:
            if _default_service is None:
                _default_service = ASLModelService()
                logger.info(
                    "ASL recognition model loaded from %s",
                    _default_service.model_path,
                )

    return _default_service


def get_default_service() -> ASLModelService:
    """Return the model service created during FastAPI startup."""
    if _default_service is None:
        raise RuntimeError(
            "Recognition model is not initialized. FastAPI startup must complete "
            "before recognition requests are handled."
        )

    return _default_service


def _get_default_service() -> ASLModelService:
    return get_default_service()


def predict_from_landmarks(landmarks) -> Dict[str, object]:
    return get_default_service().predict(landmarks)
