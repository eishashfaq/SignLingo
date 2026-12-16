import { requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

let AslRecognition = null;
try {
  // Local Expo module (available in dev/EAS builds that include this module).
  AslRecognition = requireNativeModule('AslRecognition');
} catch {
  // Expo Go / web / module not included in this binary.
  AslRecognition = null;
}

export function isOnDeviceRecognitionAvailable() {
  return Platform.OS === 'android' && !!AslRecognition && typeof AslRecognition.recognizeVideo === 'function';
}

export async function getOnDeviceRecognitionStatus() {
  if (!isOnDeviceRecognitionAvailable()) {
    return {
      available: false,
      reason: Platform.OS !== 'android'
        ? 'On-device ASL recognition is currently implemented for Android only.'
        : 'Native ASL recognition module is not installed in this build.',
    };
  }
  return AslRecognition.getStatus();
}

/**
 * Runs fully on-device recognition from a local video URI.
 * IMPORTANT: caller must delete the temp video after this resolves/rejects.
 */
export async function recognizeVideoOnDevice(videoUri, options = {}) {
  if (!isOnDeviceRecognitionAvailable()) {
    const err = new Error('On-device recognition is not available in this build.');
    err.code = 'on_device_unavailable';
    throw err;
  }
  if (typeof videoUri !== 'string' || !videoUri) {
    const err = new Error('A local video file is required for on-device recognition.');
    err.code = 'invalid_video';
    throw err;
  }

  const includeDiagnosticPreview = options?.includeDiagnosticPreview === true;
  const canPreview =
    includeDiagnosticPreview &&
    typeof AslRecognition.recognizeVideoWithPreview === 'function';

  const result = canPreview
    ? await AslRecognition.recognizeVideoWithPreview(videoUri)
    : await AslRecognition.recognizeVideo(videoUri);

  return normalizeResult(result);
}

// Diagnostic PREVIEW ONLY - TEMPORARY.
// Accepts only compact in-memory JPEG previews from the native diagnostic method.
function normalizeDiagnosticPreviewFrames(value) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      const base64 = typeof item?.data_base64 === 'string' ? item.data_base64.trim() : '';
      if (!base64) return null;

      return {
        label: typeof item?.label === 'string' ? item.label : 'frame',
        frame_index: Number.isFinite(Number(item?.frame_index)) ? Number(item.frame_index) : null,
        timestamp_ms: Number.isFinite(Number(item?.timestamp_ms)) ? Number(item.timestamp_ms) : null,
        width: Number.isFinite(Number(item?.width)) ? Number(item.width) : null,
        height: Number.isFinite(Number(item?.height)) ? Number(item.height) : null,
        data_uri: `data:image/jpeg;base64,${base64}`,
      };
    })
    .filter(Boolean)
    .slice(0, 3);
}

function normalizeResult(result) {
  const r = result && typeof result === 'object' ? result : {};
  const top = Array.isArray(r.top_predictions) ? r.top_predictions.map((p) => ({
    word: String(p?.word ?? ''),
    class_index: Number(p?.class_index ?? -1),
    score: typeof p?.score === 'number' ? p.score : Number(p?.score ?? NaN),
  })) : [];

  const word = typeof r.word === 'string' ? r.word : (top[0]?.word ?? '');
  const classIndex = Number.isFinite(Number(r.class_index)) ? Number(r.class_index) : (top[0]?.class_index ?? -1);
  const rawScore = typeof r.raw_score === 'number' ? r.raw_score : Number(r.raw_score ?? top[0]?.score ?? NaN);

  return {
    success: r.success !== false && !!word,
    message: r.message || 'Recognition completed on device',
    prediction: {
      word,
      class_index: classIndex,
      raw_score: Number.isFinite(rawScore) ? rawScore : null,
      score_type: r.score_type || 'raw uncalibrated model score',
    },
    top_predictions: top,
    // Diagnostic PREVIEW ONLY - TEMPORARY. In-memory data URLs; never persisted or uploaded.
    diagnostic_preview_frames: normalizeDiagnosticPreviewFrames(r.diagnostic_preview_frames),
    video: {
      filename: 'local-recording (processed on device; not uploaded)',
      width: r.video_width ?? null,
      height: r.video_height ?? null,
      fps: null,
      frame_count: r.processed_frames ?? r.frames_used ?? null,
      duration_seconds: typeof r.video_duration_ms === 'number' ? r.video_duration_ms / 1000 : null,
      processed_frames: r.processed_frames ?? r.frames_used ?? null,
    },
    limitations: [
      'This model recognizes isolated ASL words from a fixed 250-word vocabulary.',
      'It does not perform continuous ASL sentence translation.',
      'Raw model scores are not calibrated probabilities.',
    ],
    privacy: {
      on_device: true,
      uploaded: false,
      stored: false,
    },
    debug: {
      extraction_ms: r.extraction_ms ?? null,
      landmark_layout: r.landmark_layout ?? null,
      frames_sampled: r.frames_sampled ?? null,
      frames_with_any_landmarks: r.frames_with_any_landmarks ?? null,
      frames_with_face_landmarks: r.frames_with_face_landmarks ?? null,
      frames_with_pose_landmarks: r.frames_with_pose_landmarks ?? null,
      frames_with_left_hand_landmarks: r.frames_with_left_hand_landmarks ?? null,
      frames_with_right_hand_landmarks: r.frames_with_right_hand_landmarks ?? null,
      input_shape: r.input_shape ?? null,
      // Safe diagnostics (no video/frame/landmark payloads)
      frame_read_failures: r.frame_read_failures ?? null,
      frames_with_face_results: r.frames_with_face_results ?? null,
      frames_with_pose_results: r.frames_with_pose_results ?? null,
      frames_with_hand_results: r.frames_with_hand_results ?? null,
      hand_detections_total: r.hand_detections_total ?? null,
      hand_labels_seen: r.hand_labels_seen ?? null,
      max_frame_dim_used: r.max_frame_dim_used ?? null,
      target_frame_count: r.target_frame_count ?? null,
      // Per-frame hand diagnostics (no coordinates/paths/media)
      hand_frames: Array.isArray(r.hand_frames) ? r.hand_frames.map((f) => ({
        frame_index: Number.isFinite(Number(f?.frame_index)) ? Number(f.frame_index) : null,
        hands_detected: Number.isFinite(Number(f?.hands_detected)) ? Number(f.hands_detected) : null,
        handedness_labels: Array.isArray(f?.handedness_labels) ? f.handedness_labels.map((l) => String(l)) : [],
        both_hands_detected: f?.both_hands_detected === true,
      })) : null,
      frames_with_zero_hands: r.frames_with_zero_hands ?? null,
      frames_with_one_hand: r.frames_with_one_hand ?? null,
      frames_with_two_hands: r.frames_with_two_hands ?? null,
      frames_with_more_than_two_hands: r.frames_with_more_than_two_hands ?? null,
      frames_with_both_left_and_right_labels: r.frames_with_both_left_and_right_labels ?? null,
      frames_with_duplicate_hand_labels: r.frames_with_duplicate_hand_labels ?? null,
      total_left_hand_detections: r.total_left_hand_detections ?? null,
      total_right_hand_detections: r.total_right_hand_detections ?? null,
    },
    note: r.note || null,
  };
}
