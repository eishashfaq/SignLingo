# Native module (local)
This module provides on-device ASL recognition for SignLingo.

## Required bundled assets (Android)
Place these files in `android/src/main/assets/models/`:
- `model.tflite` (existing SignLingo model, copied)
- `sign_to_prediction_index_map.json` (copied)

MediaPipe Tasks models (required for landmark extraction, NOT committed here):
- `models/mediapipe/face_landmarker.task`
- `models/mediapipe/hand_landmarker.task`
- `models/mediapipe/pose_landmarker_full.task`

These must be obtained from official MediaPipe model distribution and bundled locally before building.
The module throws a clear error when they are missing.

## Privacy
- Processes video locally.
- No video/frame/landmark upload.
- Caller must delete temp video files after use.
