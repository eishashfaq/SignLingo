package expo.modules.aslrecognition

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.media.Image
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarkerResult
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarkerResult
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Extracts landmarks from a video into the SignLingo model layout:
 *   [T, 543, 3] flattened as frame-major, landmark-major, xyz.
 * Layout per frame:
 *   0..467   face (468)
 *   468..488 left hand (21)
 *   489..521 pose (33)
 *   522..542 right hand (21)
 * Missing landmarks remain NaN. Values are MediaPipe normalized/image coords (x,y in [0..1], z relative).
 *
 * Compatibility notes (vs backend/services/landmark_extractor.py reference):
 * - Preserves original frame aspect ratio (no square squashing). Optional proportional downscale only.
 * - Preserves frame rotation metadata.
 * - Uses chronological sequential frame decoding (MediaExtractor + MediaCodec) and caps at MAX_FRAMES.
 * - Uses same 543 landmark ordering and NaN-for-missing semantics.
 * - No extra normalization is applied (model receives raw x/y/z as extracted).
 * Remaining uncertainty: this uses MediaPipe Tasks (face/pose/hand) instead of legacy
 * MediaPipe Holistic; landmark topology/handedness semantics may not be perfectly identical.
 */
class VideoLandmarkExtractor(private val context: Context) {

  data class ExtractionResult(
    val landmarksFlat: List<Double>,
    val frameCount: Int,
    val width: Int,
    val height: Int,
    val durationMs: Long,
    val framesSampled: Int,
    val framesWithAnyLandmarks: Int,
    val framesWithFaceLandmarks: Int,
    val framesWithPoseLandmarks: Int,
    val framesWithLeftHandLandmarks: Int,
    val framesWithRightHandLandmarks: Int,
    // Safe diagnostics (no frame/landmark media data)
    val frameReadFailures: Int,
    val framesWithFaceResults: Int,
    val framesWithPoseResults: Int,
    val framesWithHandResults: Int,
    val handDetectionsTotal: Int,
    val handLabelsSeen: String,
    val maxFrameDimUsed: Int,
    val targetFrameCount: Int,
    // Per-frame hand diagnostics (no coordinates/paths/media)
    val handFrames: List<Map<String, Any?>>,
    val framesWithZeroHands: Int,
    val framesWithOneHand: Int,
    val framesWithTwoHands: Int,
    val framesWithMoreThanTwoHands: Int,
    val framesWithBothLeftAndRightLabels: Int,
    val framesWithDuplicateHandLabels: Int,
    val totalLeftHandDetections: Int,
    val totalRightHandDetections: Int,
    // Diagnostic PREVIEW ONLY - TEMPORARY: small in-memory JPEG previews, never persisted.
    val diagnosticPreviewFrames: List<Map<String, Any?>>
  )

  private data class VideoMeta(
    val durationMs: Long,
    val width: Int,
    val height: Int,
    val rotation: Int,
    val frameCountMeta: Int
  )

  fun extract(
    videoUri: String,
    includeDiagnosticPreview: Boolean = false
  ): ExtractionResult {
    val uri = android.net.Uri.parse(videoUri)
    val meta = readVideoMeta(uri)
    if (meta.durationMs <= 0L) throw IllegalArgumentException("Video has no readable duration")

    val (targetW, targetH) = aspectScaledSize(meta.width, meta.height, MAX_FRAME_DIM)
    val frameLimit = MAX_FRAMES
    Log.i(TAG, "Video meta: durationMs=${meta.durationMs} size=${meta.width}x${meta.height} rot=${meta.rotation} frameCountMeta=${meta.frameCountMeta} frameLimit=$frameLimit decode=${targetW}x${targetH}")

    val landmarkers = buildLandmarkers()
    landmarkers.use {
      val frames = ArrayList<FloatArray>(min(frameLimit, max(16, meta.frameCountMeta)))
      var framesWithAny = 0
      var framesWithFace = 0
      var framesWithPose = 0
      var framesWithLeftHand = 0
      var framesWithRightHand = 0
      var sampled = 0
      var frameReadFailures = 0
      var framesWithFaceResults = 0
      var framesWithPoseResults = 0
      var framesWithHandResults = 0
      var handDetectionsTotal = 0
      val handLabels = linkedSetOf<String>()
      val handFrameDiagnostics = ArrayList<Map<String, Any?>>()
      var framesWithZeroHands = 0
      var framesWithOneHand = 0
      var framesWithTwoHands = 0
      var framesWithMoreThanTwoHands = 0
      var framesWithBothLeftAndRightLabels = 0
      var framesWithDuplicateHandLabels = 0
      var totalLeftHandDetections = 0
      var totalRightHandDetections = 0

      // Diagnostic PREVIEW ONLY - TEMPORARY.
      // Keeps only compact JPEG/Base64 entries; full-size bitmaps are still recycled by the callback.
      val diagnosticPreviewCandidates = LinkedHashMap<Int, Map<String, Any?>>()
      var diagnosticEarlyPreview: Map<String, Any?>? = null
      var diagnosticLatestPreview: Map<String, Any?>? = null
      // Latest accepted frame is kept as a small scaled bitmap (no JPEG/Base64 per frame)
      // and encoded once after decoding. Declared before the try so the finally below can
      // always recycle it, including when extraction fails or throws.
      var diagnosticLatestThumbnail: Bitmap? = null
      var diagnosticLatestFrameIndex = -1
      var diagnosticLatestTimestampMs = 0L

      try {
        decodeFramesSequentially(uri = uri, targetW = targetW, targetH = targetH, rotation = meta.rotation, maxFrames = frameLimit) { frameIndex, bitmap, presentationTimeUs ->
          sampled++
          try {
            val row = FloatArray(NUM_LANDMARKS * NUM_COORDS) { Float.NaN }
            val mpImage = BitmapImageBuilder(bitmap).build()
            // Use monotonically non-decreasing timestamp in ms for VIDEO mode.
            val tsMs = max(0L, presentationTimeUs / 1000L)

            val face = landmarkers.face.detectForVideo(mpImage, tsMs)
            val pose = landmarkers.pose.detectForVideo(mpImage, tsMs)
            val hands = landmarkers.hands.detectForVideo(mpImage, tsMs)

            val faceCount = face?.faceLandmarks()?.size ?: 0
            val poseCount = pose?.landmarks()?.size ?: 0
            val handCount = hands?.landmarks()?.size ?: 0
            if (faceCount > 0) framesWithFaceResults++
            if (poseCount > 0) framesWithPoseResults++
            if (handCount > 0) framesWithHandResults++
            handDetectionsTotal += handCount

            val frameHandLabels = ArrayList<String>(handCount)
            if (handCount > 0) {
              val handed = hands?.handedness() ?: emptyList()
              for (h in 0 until handCount) {
                val label = handed.getOrNull(h)?.firstOrNull()?.categoryName()?.trim().orEmpty()
                val normalized = if (label.isEmpty()) "unknown" else label.lowercase()
                frameHandLabels.add(normalized)
                handLabels.add(normalized)
                if (normalized == "left") totalLeftHandDetections++
                if (normalized == "right") totalRightHandDetections++
              }
            }

            when (handCount) {
              0 -> framesWithZeroHands++
              1 -> framesWithOneHand++
              2 -> framesWithTwoHands++
              else -> if (handCount > 2) framesWithMoreThanTwoHands++
            }
            val hasLeftLabel = frameHandLabels.any { it == "left" }
            val hasRightLabel = frameHandLabels.any { it == "right" }
            val hasBothLeftAndRightLabels = hasLeftLabel && hasRightLabel
            val hasDuplicateLabels = frameHandLabels.size != frameHandLabels.toSet().size
            if (hasBothLeftAndRightLabels) framesWithBothLeftAndRightLabels++
            if (hasDuplicateLabels) framesWithDuplicateHandLabels++

            handFrameDiagnostics.add(
              mapOf(
                "frame_index" to frameIndex,
                "hands_detected" to handCount,
                "handedness_labels" to frameHandLabels.toList(),
                "both_hands_detected" to (handCount == 2)
              )
            )

            if (frameIndex < 3 || (frames.size + 1) % 50 == 0) {
              Log.d(TAG, "frame[$frameIndex] tsMs=$tsMs bmp=${bitmap.width}x${bitmap.height} face=$faceCount pose=$poseCount hands=$handCount labels=${frameHandLabels.joinToString(",")}")
            }

            // Diagnostic PREVIEW ONLY - TEMPORARY.
            // Encode only the early frame and the bounded middle candidates here.
            // The latest accepted frame is kept as a small bitmap and encoded once after decoding.
            if (includeDiagnosticPreview) {
              val isEarlyFrame = diagnosticEarlyPreview == null
              val isCandidateFrame =
                frameIndex < DIAGNOSTIC_PREVIEW_INITIAL_CANDIDATES ||
                frameIndex % DIAGNOSTIC_PREVIEW_CANDIDATE_INTERVAL == 0

              if (isEarlyFrame || isCandidateFrame) {
                val preview = createDiagnosticPreviewFrame(bitmap, frameIndex, presentationTimeUs)
                if (preview != null) {
                  if (isEarlyFrame) diagnosticEarlyPreview = preview
                  if (isCandidateFrame) diagnosticPreviewCandidates[frameIndex] = preview
                }
              }

              // Keep only a small scaled thumbnail of the latest accepted frame.
              // No JPEG/Base64 work per frame; encoding happens once after the loop.
              try { diagnosticLatestThumbnail?.recycle() } catch (_: Throwable) {}
              diagnosticLatestThumbnail = createDiagnosticThumbnail(bitmap)
              diagnosticLatestFrameIndex = frameIndex
              diagnosticLatestTimestampMs = presentationTimeUs / 1000L
            }

            val hasFace = fillFace(row, face)
            val hasPose = fillPose(row, pose)
            val handPresence = fillHands(row, hands)
            val hasLeft = handPresence.left
            val hasRight = handPresence.right
            val any = hasFace || hasPose || hasLeft || hasRight

            if (hasFace) framesWithFace++
            if (hasPose) framesWithPose++
            if (hasLeft) framesWithLeftHand++
            if (hasRight) framesWithRightHand++
            if (any) framesWithAny++
            frames.add(row)
          } finally {
            try { bitmap.recycle() } catch (_: Throwable) {}
          }
        }

        if (includeDiagnosticPreview) {
          diagnosticLatestPreview = diagnosticLatestThumbnail?.let { thumbnail ->
            encodeDiagnosticThumbnail(
              thumbnail,
              diagnosticLatestFrameIndex,
              diagnosticLatestTimestampMs
            )
          }
        }
      } finally {
        // Guaranteed cleanup even if decoding or latest-frame encoding throws.
        try { diagnosticLatestThumbnail?.recycle() } catch (_: Throwable) {}
        diagnosticLatestThumbnail = null
      }

      if (frames.isEmpty()) throw IllegalArgumentException("No readable frames could be decoded from the video")
      // frameReadFailures is not available from MediaCodec callback path; keep 0 when decode succeeds.
      // A decode exception is surfaced as a clear error (no silent fallback).
      val decodedCount = sampled
      val _unused = frameReadFailures // kept for diagnostic field compatibility
      if (framesWithAny == 0) {
        throw IllegalArgumentException(
          "No face/hand/pose landmarks were detected in the video. " +
            "decoded=$decodedCount decode=${targetW}x${targetH} rot=${meta.rotation} faceResults=$framesWithFaceResults poseResults=$framesWithPoseResults handResults=$framesWithHandResults"
        )
      }

      val flat = ArrayList<Double>(frames.size * NUM_LANDMARKS * NUM_COORDS)
      for (row in frames) {
        for (v in row) flat.add(v.toDouble())
      }

      // Diagnostic PREVIEW ONLY - TEMPORARY.
      // Select early/middle/late from the ACTUAL accepted frame count, never the 384-frame cap.
      // Wrapped so a preview-only failure can never fail otherwise successful recognition.
      val diagnosticPreviewFrames = if (includeDiagnosticPreview) {
        try {
          selectDiagnosticPreviewFrames(
            acceptedFrameCount = frames.size,
            early = diagnosticEarlyPreview,
            latest = diagnosticLatestPreview,
            candidates = diagnosticPreviewCandidates
          )
        } catch (_: Throwable) {
          Log.w(TAG, "Diagnostic preview selection skipped")
          emptyList()
        }
      } else {
        emptyList()
      }

      Log.i(TAG, "Extraction done: decoded=$decodedCount frames=${frames.size} any=$framesWithAny face=$framesWithFace pose=$framesWithPose left=$framesWithLeftHand right=$framesWithRightHand faceResults=$framesWithFaceResults handResults=$framesWithHandResults labels=${handLabels.joinToString(",")}")

      return ExtractionResult(
        landmarksFlat = flat,
        frameCount = frames.size,
        width = meta.width,
        height = meta.height,
        durationMs = meta.durationMs,
        framesSampled = sampled,
        framesWithAnyLandmarks = framesWithAny,
        framesWithFaceLandmarks = framesWithFace,
        framesWithPoseLandmarks = framesWithPose,
        framesWithLeftHandLandmarks = framesWithLeftHand,
        framesWithRightHandLandmarks = framesWithRightHand,
        frameReadFailures = frameReadFailures,
        framesWithFaceResults = framesWithFaceResults,
        framesWithPoseResults = framesWithPoseResults,
        framesWithHandResults = framesWithHandResults,
        handDetectionsTotal = handDetectionsTotal,
        handLabelsSeen = if (handLabels.isEmpty()) "none" else handLabels.joinToString(","),
        maxFrameDimUsed = MAX_FRAME_DIM,
        targetFrameCount = min(frameLimit, if (meta.frameCountMeta > 0) meta.frameCountMeta else frameLimit),
        handFrames = handFrameDiagnostics,
        framesWithZeroHands = framesWithZeroHands,
        framesWithOneHand = framesWithOneHand,
        framesWithTwoHands = framesWithTwoHands,
        framesWithMoreThanTwoHands = framesWithMoreThanTwoHands,
        framesWithBothLeftAndRightLabels = framesWithBothLeftAndRightLabels,
        framesWithDuplicateHandLabels = framesWithDuplicateHandLabels,
        totalLeftHandDetections = totalLeftHandDetections,
        totalRightHandDetections = totalRightHandDetections,
        diagnosticPreviewFrames = diagnosticPreviewFrames
      )
    }
  }

  private fun readVideoMeta(uri: android.net.Uri): VideoMeta {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, uri)
      val durationMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
      val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
      val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
      val rotation = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      val frameCountMeta = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_FRAME_COUNT)?.toIntOrNull() ?: 0
      return VideoMeta(durationMs = durationMs, width = width, height = height, rotation = rotation, frameCountMeta = frameCountMeta)
    } finally {
      try { retriever.release() } catch (_: Throwable) {}
    }
  }

  private fun decodeFramesSequentially(
    uri: android.net.Uri,
    targetW: Int,
    targetH: Int,
    rotation: Int,
    maxFrames: Int,
    onFrame: (frameIndex: Int, bitmap: Bitmap, presentationTimeUs: Long) -> Unit
  ) {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    var frameIndex = 0
    var sawInputEos = false
    var sawOutputEos = false
    var lastAcceptedTimestampMs = -1L
    try {
      extractor.setDataSource(context, uri, null)
      val trackIndex = selectVideoTrack(extractor)
      if (trackIndex < 0) {
        throw IllegalArgumentException("No video track found in recording")
      }
      extractor.selectTrack(trackIndex)
      val format = extractor.getTrackFormat(trackIndex)
      val mime = format.getString(MediaFormat.KEY_MIME) ?: throw IllegalArgumentException("Video track MIME type is missing")
      codec = MediaCodec.createDecoderByType(mime)
      codec.configure(format, null, null, 0)
      codec.start()

      val bufferInfo = MediaCodec.BufferInfo()
      while (!sawOutputEos && frameIndex < maxFrames) {
        if (!sawInputEos) {
          val inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
          if (inputIndex >= 0) {
            val inputBuffer = codec.getInputBuffer(inputIndex)
            if (inputBuffer == null) {
              codec.queueInputBuffer(inputIndex, 0, 0, 0L, 0)
            } else {
              val sampleSize = extractor.readSampleData(inputBuffer, 0)
              if (sampleSize < 0) {
                codec.queueInputBuffer(inputIndex, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                sawInputEos = true
              } else {
                val sampleTimeUs = extractor.sampleTime
                val flags = extractor.sampleFlags
                codec.queueInputBuffer(inputIndex, 0, sampleSize, max(0L, sampleTimeUs), flags)
                extractor.advance()
              }
            }
          }
        }

        val outputIndex = codec.dequeueOutputBuffer(bufferInfo, TIMEOUT_US)
        when {
          outputIndex >= 0 -> {
            val image = codec.getOutputImage(outputIndex)
            val isEos = (bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
            val doRender = bufferInfo.size > 0 && image != null && frameIndex < maxFrames
            var processedBitmap: Bitmap? = null
            try {
              if (doRender) {
                val ptsUs = bufferInfo.presentationTimeUs
                val tsMs = ptsUs / 1000L
                // MediaPipe VIDEO mode requires strictly increasing timestamps in milliseconds.
                // Convert original PTS to ms before acceptance; skip duplicate/decreasing ms timestamps.
                // Preserve chronological decode order; do not do timestamp-based frame sampling or fabricate timestamps.
                if (ptsUs >= 0L && (lastAcceptedTimestampMs < 0L || tsMs > lastAcceptedTimestampMs)) {
                  val bitmap = imageToBitmap(image!!)
                  processedBitmap = transformFrame(bitmap, targetW, targetH, rotation)
                  if (processedBitmap !== bitmap) {
                    bitmap.recycle()
                  }
                  onFrame(frameIndex, processedBitmap, ptsUs)
                  lastAcceptedTimestampMs = tsMs
                  frameIndex++
                  processedBitmap = null // ownership transferred to callback
                } else {
                  Log.w(TAG, "Skipping decoded frame with non-strictly-increasing MediaPipe timestamp ptsUs=$ptsUs tsMs=$tsMs lastAcceptedTsMs=$lastAcceptedTimestampMs")
                }
              }
            } catch (e: Throwable) {
              processedBitmap?.recycle()
              throw e
            } finally {
              try { image?.close() } catch (_: Throwable) {}
              try { codec.releaseOutputBuffer(outputIndex, false) } catch (_: Throwable) {}
            }
            if (isEos) {
              sawOutputEos = true
            }
          }
          outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
            // No-op; we use getOutputImage() per frame.
          }
          outputIndex == MediaCodec.INFO_TRY_AGAIN_LATER -> {
            if (sawInputEos) {
              // Drain until EOS.
            }
          }
        }
      }

      if (frameIndex == 0) {
        throw IllegalArgumentException("No decodable video frames were produced by the decoder")
      }
    } catch (e: IllegalArgumentException) {
      throw e
    } catch (e: Throwable) {
      throw IllegalStateException("Sequential video decode failed: ${e.message ?: e.toString()}", e)
    } finally {
      try { codec?.stop() } catch (_: Throwable) {}
      try { codec?.release() } catch (_: Throwable) {}
      try { extractor.release() } catch (_: Throwable) {}
    }
  }

  private fun selectVideoTrack(extractor: MediaExtractor): Int {
    for (i in 0 until extractor.trackCount) {
      val format = extractor.getTrackFormat(i)
      val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
      if (mime.startsWith("video/")) return i
    }
    return -1
  }

  private fun transformFrame(source: Bitmap, targetW: Int, targetH: Int, rotation: Int): Bitmap {
    val scaled = scaleBitmapIfNeeded(source, targetW, targetH)
    val rotated = rotateBitmapIfNeeded(scaled, rotation)
    if (scaled !== source && scaled !== rotated) {
      scaled.recycle()
    }
    return rotated
  }

  private fun scaleBitmapIfNeeded(source: Bitmap, targetW: Int, targetH: Int): Bitmap {
    if (targetW <= 0 || targetH <= 0) return source
    val w = source.width
    val h = source.height
    if (w <= 0 || h <= 0) return source
    // targetW/targetH already preserve aspect ratio relative to metadata; never squash.
    val scale = min(targetW.toFloat() / w.toFloat(), targetH.toFloat() / h.toFloat())
    if (scale >= 0.999f) return source
    val outW = max(1, (w * scale).roundToInt())
    val outH = max(1, (h * scale).roundToInt())
    if (outW == w && outH == h) return source
    return Bitmap.createScaledBitmap(source, outW, outH, true)
  }

  private fun rotateBitmapIfNeeded(source: Bitmap, rotation: Int): Bitmap {
    if (rotation == 0) return source
    return try {
      val m = Matrix()
      m.postRotate(rotation.toFloat())
      val rotated = Bitmap.createBitmap(source, 0, 0, source.width, source.height, m, true)
      if (rotated === source) source else rotated
    } catch (_: Throwable) {
      source
    }
  }

  private fun imageToBitmap(image: Image): Bitmap {
    // MediaCodec decoder output for this path is expected as YUV_420_888.
    return when (image.format) {
      ImageFormat.YUV_420_888 -> yuv420888ToBitmap(image)
      else -> throw IllegalArgumentException(
        "Unsupported decoder image format: ${image.format} (expected ImageFormat.YUV_420_888=${ImageFormat.YUV_420_888})"
      )
    }
  }

  private fun yuv420888ToBitmap(image: Image): Bitmap {
    val planes = image.planes
    if (planes == null || planes.size < 3) {
      throw IllegalArgumentException("Invalid YUV_420_888 image: expected 3 planes, got ${planes?.size ?: 0}")
    }

    val crop = image.cropRect
    val cropLeft = crop.left
    val cropTop = crop.top
    val cropWidth = crop.width()
    val cropHeight = crop.height()
    if (cropLeft < 0 || cropTop < 0 || cropWidth <= 0 || cropHeight <= 0 || crop.right > image.width || crop.bottom > image.height) {
      throw IllegalArgumentException(
        "Invalid YUV_420_888 cropRect: left=$cropLeft top=$cropTop width=$cropWidth height=$cropHeight image=${image.width}x${image.height}"
      )
    }

    val yPlane = planes[0]
    val uPlane = planes[1]
    val vPlane = planes[2]
    val yBuffer = yPlane.buffer
    val uBuffer = uPlane.buffer
    val vBuffer = vPlane.buffer
    if (yBuffer == null || uBuffer == null || vBuffer == null) {
      throw IllegalArgumentException("Invalid YUV_420_888 image: null plane buffer")
    }

    val yRowStride = yPlane.rowStride
    val yPixelStride = yPlane.pixelStride
    val uRowStride = uPlane.rowStride
    val uPixelStride = uPlane.pixelStride
    val vRowStride = vPlane.rowStride
    val vPixelStride = vPlane.pixelStride
    if (yRowStride == 0 || uRowStride == 0 || vRowStride == 0 || yPixelStride <= 0 || uPixelStride <= 0 || vPixelStride <= 0) {
      throw IllegalArgumentException(
        "Invalid YUV_420_888 plane strides: y(rs=$yRowStride,ps=$yPixelStride) u(rs=$uRowStride,ps=$uPixelStride) v(rs=$vRowStride,ps=$vPixelStride)"
      )
    }

    val argb = IntArray(cropWidth * cropHeight)
    var out = 0
    for (y in 0 until cropHeight) {
      val srcY = cropTop + y
      val yRow = yRowStride * srcY
      val chromaRow = (srcY / 2)
      val uvRowU = uRowStride * chromaRow
      val uvRowV = vRowStride * chromaRow
      for (x in 0 until cropWidth) {
        val srcX = cropLeft + x
        val yIndex = yRow + yPixelStride * srcX
        val chromaCol = (srcX / 2)
        val uIndex = uvRowU + uPixelStride * chromaCol
        val vIndex = uvRowV + vPixelStride * chromaCol

        val yVal = readPlaneByte(yBuffer, yIndex, "Y", x, y, cropLeft, cropTop, yRowStride, yPixelStride).toInt() and 0xFF
        val uVal = (readPlaneByte(uBuffer, uIndex, "U", x, y, cropLeft, cropTop, uRowStride, uPixelStride).toInt() and 0xFF) - 128
        val vVal = (readPlaneByte(vBuffer, vIndex, "V", x, y, cropLeft, cropTop, vRowStride, vPixelStride).toInt() and 0xFF) - 128

        // BT.601 limited-range conversion (common for video).
        val c = max(0, yVal - 16)
        val r = clamp255((298 * c + 409 * vVal + 128) shr 8)
        val g = clamp255((298 * c - 100 * uVal - 208 * vVal + 128) shr 8)
        val b = clamp255((298 * c + 516 * uVal + 128) shr 8)
        argb[out++] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
      }
    }

    return Bitmap.createBitmap(argb, cropWidth, cropHeight, Bitmap.Config.ARGB_8888)
  }

  private fun readPlaneByte(
    buffer: ByteBuffer,
    index: Int,
    plane: String,
    x: Int,
    y: Int,
    cropLeft: Int,
    cropTop: Int,
    rowStride: Int,
    pixelStride: Int
  ): Byte {
    if (index < 0) {
      throw IllegalArgumentException(
        "Invalid $plane plane index $index (negative) at crop(x=$x,y=$y) cropOffset=($cropLeft,$cropTop) rowStride=$rowStride pixelStride=$pixelStride pos=${buffer.position()} limit=${buffer.limit()}"
      )
    }
    val absolute = buffer.position() + index
    if (absolute >= buffer.limit()) {
      throw IllegalArgumentException(
        "Invalid $plane plane index $index (absolute=$absolute) outside buffer limit ${buffer.limit()} at crop(x=$x,y=$y) cropOffset=($cropLeft,$cropTop) rowStride=$rowStride pixelStride=$pixelStride pos=${buffer.position()} capacity=${buffer.capacity()}"
      )
    }
    return buffer.get(absolute)
  }

  private fun clamp255(v: Int): Int = when {
    v < 0 -> 0
    v > 255 -> 255
    else -> v
  }

  private data class Landmarkers(
    val face: FaceLandmarker,
    val pose: PoseLandmarker,
    val hands: HandLandmarker
  ) : Closeable {
    override fun close() {
      try { face.close() } catch (e: Throwable) { Log.w(TAG, "Failed to close face landmarker", e) }
      try { pose.close() } catch (e: Throwable) { Log.w(TAG, "Failed to close pose landmarker", e) }
      try { hands.close() } catch (e: Throwable) { Log.w(TAG, "Failed to close hand landmarker", e) }
    }
  }

  private data class HandPresence(val left: Boolean, val right: Boolean)

  private fun buildLandmarkers(): Landmarkers {
    // All three landmarkers are required for the 543-landmark layout:
    // face(468) + left_hand(21) + pose(33) + right_hand(21).
    // Models must be bundled locally under models/mediapipe/ (no network download).
    var face: FaceLandmarker? = null
    var pose: PoseLandmarker? = null
    var hands: HandLandmarker? = null

    try {
      face = createFaceLandmarker()
      pose = createPoseLandmarker()
      hands = createHandLandmarker()
      return Landmarkers(face = face, pose = pose, hands = hands)
    } catch (e: Throwable) {
      try { hands?.close() } catch (closeError: Throwable) { Log.w(TAG, "Failed to close hand landmarker after init error", closeError) }
      try { pose?.close() } catch (closeError: Throwable) { Log.w(TAG, "Failed to close pose landmarker after init error", closeError) }
      try { face?.close() } catch (closeError: Throwable) { Log.w(TAG, "Failed to close face landmarker after init error", closeError) }
      throw IllegalStateException(
        "Failed to initialize required on-device MediaPipe landmarkers (face, pose, hands). " +
          "Expected local assets: models/mediapipe/face_landmarker.task, " +
          "models/mediapipe/pose_landmarker_full.task, models/mediapipe/hand_landmarker.task. " +
          "All three are required for the 543-landmark ASL model input. " +
          "Cause: ${e.message ?: e.toString()}",
        e
      )
    }
  }

  private fun createFaceLandmarker(): FaceLandmarker {
    val base = BaseOptions.builder()
      .setModelAssetPath("models/mediapipe/face_landmarker.task")
      .build()
    val opts = FaceLandmarker.FaceLandmarkerOptions.builder()
      .setBaseOptions(base)
      .setRunningMode(RunningMode.VIDEO)
      .setNumFaces(1)
      .setMinFaceDetectionConfidence(0.3f)
      .setMinFacePresenceConfidence(0.3f)
      .setMinTrackingConfidence(0.3f)
      .setOutputFaceBlendshapes(false)
      .setOutputFacialTransformationMatrixes(false)
      .build()
    return FaceLandmarker.createFromOptions(context, opts)
  }

  private fun createPoseLandmarker(): PoseLandmarker {
    val base = BaseOptions.builder()
      .setModelAssetPath("models/mediapipe/pose_landmarker_full.task")
      .build()
    val opts = PoseLandmarker.PoseLandmarkerOptions.builder()
      .setBaseOptions(base)
      .setRunningMode(RunningMode.VIDEO)
      .setNumPoses(1)
      .setMinPoseDetectionConfidence(0.5f)
      .setMinPosePresenceConfidence(0.5f)
      .setMinTrackingConfidence(0.5f)
      .build()
    return PoseLandmarker.createFromOptions(context, opts)
  }

  private fun createHandLandmarker(): HandLandmarker {
    val base = BaseOptions.builder()
      .setModelAssetPath("models/mediapipe/hand_landmarker.task")
      .build()
    val opts = HandLandmarker.HandLandmarkerOptions.builder()
      .setBaseOptions(base)
      .setRunningMode(RunningMode.VIDEO)
      .setNumHands(2)
      .setMinHandDetectionConfidence(0.35f)
      .setMinHandPresenceConfidence(0.35f)
      .setMinTrackingConfidence(0.35f)
      .build()
    return HandLandmarker.createFromOptions(context, opts)
  }

  private fun aspectScaledSize(width: Int, height: Int, maxDim: Int): Pair<Int, Int> {
    if (width <= 0 || height <= 0 || maxDim <= 0) return Pair(0, 0)
    val w = width.toFloat()
    val h = height.toFloat()
    val scale = min(1.0f, maxDim.toFloat() / max(w, h))
    val outW = max(1, (w * scale).roundToInt())
    val outH = max(1, (h * scale).roundToInt())
    return Pair(outW, outH)
  }

  private fun fillFace(row: FloatArray, result: FaceLandmarkerResult?): Boolean {
    val face = result?.faceLandmarks()?.firstOrNull() ?: return false
    val count = min(468, face.size)
    for (i in 0 until count) {
      val lm = face[i]
      val base = i * 3
      row[base] = lm.x()
      row[base + 1] = lm.y()
      row[base + 2] = lm.z()
    }
    // If the Tasks model returns fewer than 468 landmarks, remaining slots stay NaN.
    return count > 0
  }

  private fun fillPose(row: FloatArray, result: PoseLandmarkerResult?): Boolean {
    val pose = result?.landmarks()?.firstOrNull() ?: return false
    val count = min(33, pose.size)
    val offset = (468 + 21) * 3
    for (i in 0 until count) {
      val lm = pose[i]
      val base = offset + i * 3
      row[base] = lm.x()
      row[base + 1] = lm.y()
      row[base + 2] = lm.z()
      // visibility intentionally ignored to match backend extractor
    }
    return count > 0
  }

  private fun fillHands(row: FloatArray, result: HandLandmarkerResult?): HandPresence {
    val landmarks = result?.landmarks() ?: return HandPresence(left = false, right = false)
    val handedness = result?.handedness() ?: emptyList()
    if (landmarks.isEmpty()) return HandPresence(left = false, right = false)

    var left: List<com.google.mediapipe.tasks.components.containers.NormalizedLandmark>? = null
    var right: List<com.google.mediapipe.tasks.components.containers.NormalizedLandmark>? = null

    for (i in landmarks.indices) {
      val hand = landmarks[i]
      val label = handedness.getOrNull(i)?.firstOrNull()?.categoryName()?.lowercase()?.trim() ?: ""
      when (label) {
        "left" -> if (left == null) left = hand
        "right" -> if (right == null) right = hand
        else -> {
          // Fallback only when handedness label is missing/unknown.
          // Do not guess-swap known labels.
          if (left == null) left = hand else if (right == null) right = hand
        }
      }
    }

    var leftPresent = false
    var rightPresent = false

    if (left != null) {
      val count = min(21, left.size)
      val offset = 468 * 3
      for (i in 0 until count) {
        val lm = left[i]
        val base = offset + i * 3
        row[base] = lm.x(); row[base + 1] = lm.y(); row[base + 2] = lm.z()
      }
      leftPresent = count > 0
    }
    if (right != null) {
      val count = min(21, right.size)
      val offset = (468 + 21 + 33) * 3
      for (i in 0 until count) {
        val lm = right[i]
        val base = offset + i * 3
        row[base] = lm.x(); row[base + 1] = lm.y(); row[base + 2] = lm.z()
      }
      rightPresent = count > 0
    }
    return HandPresence(left = leftPresent, right = rightPresent)
  }

  // Diagnostic PREVIEW ONLY - TEMPORARY.
  // Small scaled copy; never returns the live source bitmap so ownership is unambiguous.
  private fun createDiagnosticThumbnail(bitmap: Bitmap): Bitmap? {
    return try {
      val (previewW, previewH) = aspectScaledSize(
        bitmap.width,
        bitmap.height,
        DIAGNOSTIC_PREVIEW_MAX_DIM
      )
      if (previewW <= 0 || previewH <= 0) {
        null
      } else {
        val scaled = Bitmap.createScaledBitmap(bitmap, previewW, previewH, true)
        if (scaled === bitmap) bitmap.copy(Bitmap.Config.ARGB_8888, false) else scaled
      }
    } catch (_: Throwable) {
      Log.w(TAG, "Diagnostic thumbnail skipped")
      null
    }
  }

  // Diagnostic PREVIEW ONLY - TEMPORARY.
  // Caller owns the thumbnail bitmap and must recycle it.
  private fun encodeDiagnosticThumbnail(
    thumbnail: Bitmap,
    frameIndex: Int,
    timestampMs: Long
  ): Map<String, Any?>? {
    return try {
      val stream = ByteArrayOutputStream()
      try {
        if (!thumbnail.compress(Bitmap.CompressFormat.JPEG, DIAGNOSTIC_PREVIEW_QUALITY, stream)) {
          null
        } else {
          val data = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
          if (data.isEmpty()) {
            null
          } else {
            mapOf(
              "frame_index" to frameIndex,
              "timestamp_ms" to timestampMs,
              "width" to thumbnail.width,
              "height" to thumbnail.height,
              "mime" to "image/jpeg",
              "data_base64" to data
            )
          }
        }
      } finally {
        try { stream.close() } catch (_: Throwable) {}
      }
    } catch (_: Throwable) {
      Log.w(TAG, "Diagnostic preview skipped for frameIndex=$frameIndex")
      null
    }
  }

  // Diagnostic PREVIEW ONLY - TEMPORARY.
  private fun createDiagnosticPreviewFrame(
    bitmap: Bitmap,
    frameIndex: Int,
    presentationTimeUs: Long
  ): Map<String, Any?>? {
    val thumbnail = createDiagnosticThumbnail(bitmap) ?: return null
    return try {
      encodeDiagnosticThumbnail(thumbnail, frameIndex, presentationTimeUs / 1000L)
    } finally {
      try { thumbnail.recycle() } catch (_: Throwable) {}
    }
  }

  // Diagnostic PREVIEW ONLY - TEMPORARY.
  private fun selectDiagnosticPreviewFrames(
    acceptedFrameCount: Int,
    early: Map<String, Any?>?,
    latest: Map<String, Any?>?,
    candidates: Map<Int, Map<String, Any?>>
  ): List<Map<String, Any?>> {
    if (acceptedFrameCount <= 0) return emptyList()

    val selected = LinkedHashMap<Int, Map<String, Any?>>()
    fun addEntry(entry: Map<String, Any?>?) {
      val index = entry?.get("frame_index") as? Int ?: return
      if (!selected.containsKey(index)) selected[index] = entry
    }

    addEntry(early)
    addEntry(latest)

    val targetIndex = (acceptedFrameCount - 1) / 2
    val middleIndex = candidates.keys.minByOrNull { abs(it - targetIndex) }
    if (middleIndex != null) addEntry(candidates[middleIndex])

    val earlyIndex = early?.get("frame_index") as? Int
    val lateIndex = latest?.get("frame_index") as? Int

    return selected.values
      .sortedBy { (it["frame_index"] as? Int) ?: Int.MAX_VALUE }
      .map { entry ->
        val index = entry["frame_index"] as? Int
        val label = when {
          index != null && index == earlyIndex -> "early"
          index != null && index == lateIndex -> "late"
          index != null && index == middleIndex -> "middle"
          else -> "frame"
        }
        entry + ("label" to label)
      }
  }

  companion object {
    // Proportional downscale cap to limit memory/latency while preserving aspect ratio.
    // Slightly higher than before to help face/hand detection on 1080p recordings.
    private const val MAX_FRAME_DIM = 640
    private const val TIMEOUT_US = 10_000L

    // Diagnostic PREVIEW ONLY - TEMPORARY.
    private const val DIAGNOSTIC_PREVIEW_MAX_DIM = 160
    private const val DIAGNOSTIC_PREVIEW_QUALITY = 45
    private const val DIAGNOSTIC_PREVIEW_INITIAL_CANDIDATES = 16
    private const val DIAGNOSTIC_PREVIEW_CANDIDATE_INTERVAL = 8
  }
}
