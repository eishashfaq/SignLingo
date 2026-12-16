package expo.modules.aslrecognition

import android.content.Context
import android.os.SystemClock
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import org.tensorflow.lite.DataType
import org.tensorflow.lite.Interpreter
import java.io.File
import java.io.FileInputStream
import java.nio.MappedByteBuffer
import java.nio.channels.FileChannel

class AslRecognitionModule : Module() {
  private val context: Context
    get() = appContext.reactContext
      ?: throw IllegalStateException("React context is not available")

  @Volatile private var interpreter: Interpreter? = null
  @Volatile private var labels: Array<String>? = null
  @Volatile private var inputIsRank4: Boolean = false
  @Volatile private var loadError: String? = null

  private val lock = Any()

  override fun definition() = ModuleDefinition {
    Name("AslRecognition")

    AsyncFunction("getStatus") {
      ensureLoaded()

      val l = labels
      val itp = interpreter
      val err = loadError

      mapOf(
        "available" to (itp != null && l != null && l.size == NUM_LABELS),
        "modelAsset" to MODEL_ASSET,
        "labelCount" to (l?.size ?: 0),
        "maxFrames" to MAX_FRAMES,
        "landmarksPerFrame" to NUM_LANDMARKS,
        "coordsPerLandmark" to NUM_COORDS,
        "inputRank4" to inputIsRank4,
        "error" to err
      )
    }

    AsyncFunction("predictFromLandmarks") {
        landmarks: List<Double>,
        frameCount: Int ->
      predictFromFlatLandmarks(landmarks, frameCount)
    }

    AsyncFunction("recognizeVideo") { videoUri: String ->
      recognizeVideoInternal(videoUri)
    }

    // Diagnostic PREVIEW ONLY - TEMPORARY.
    AsyncFunction("recognizeVideoWithPreview") { videoUri: String ->
      recognizeVideoInternal(videoUri, includeDiagnosticPreview = true)
    }
  }

  private fun ensureLoaded() {
    if (interpreter != null && labels != null) return

    synchronized(lock) {
      if (interpreter != null && labels != null) return

      try {
        val labelMap = loadLabels()
        labels = labelMap

        val model = loadModelFile()

        val options = Interpreter.Options().apply {
          setNumThreads(4)
        }

        val itp = Interpreter(model, options)

        val inTensor = itp.getInputTensor(0)
        val outTensor = itp.getOutputTensor(0)

        val inShape = inTensor.shape()
        val outShape = outTensor.shape()

        inputIsRank4 = inShape.size == 4

        if (inShape.size != 3 && inShape.size != 4) {
          throw IllegalStateException(
            "Unsupported model input rank: ${inShape.size}"
          )
        }

        val trailing = inShape.takeLast(2).toIntArray()

        if (
          trailing.size != 2 ||
          trailing[0] != NUM_LANDMARKS ||
          trailing[1] != NUM_COORDS
        ) {
          throw IllegalStateException(
            "Unexpected model input shape: ${inShape.contentToString()}"
          )
        }

        if (inTensor.dataType() != DataType.FLOAT32) {
          throw IllegalStateException(
            "Expected float32 input, got ${inTensor.dataType()}"
          )
        }

        val validOutputShape =
          outShape.contentEquals(intArrayOf(NUM_LABELS)) ||
          outShape.contentEquals(intArrayOf(1, NUM_LABELS))

        if (!validOutputShape) {
          throw IllegalStateException(
            "Expected output shape [$NUM_LABELS] or [1, $NUM_LABELS], got ${outShape.contentToString()}"
          )
        }

        if (outTensor.dataType() != DataType.FLOAT32) {
          throw IllegalStateException(
            "Expected float32 output, got ${outTensor.dataType()}"
          )
        }

        interpreter = itp
        loadError = null

        Log.i(
          TAG,
          "Model loaded. input=${inShape.contentToString()} output=${outShape.contentToString()} rank4=$inputIsRank4"
        )
      } catch (e: Throwable) {
        loadError = e.message ?: e.toString()
        Log.e(TAG, "Failed to load model", e)
        throw e
      }
    }
  }

  private fun loadLabels(): Array<String> {
    val json = context.assets.open(LABEL_ASSET)
      .bufferedReader()
      .use { it.readText() }

    val obj = JSONObject(json)
    val out = Array(NUM_LABELS) { "" }

    val keys = obj.keys()
    var count = 0

    while (keys.hasNext()) {
      val key = keys.next()
      val idx = obj.getInt(key)

      if (idx < 0 || idx >= NUM_LABELS) {
        throw IllegalStateException(
          "Label index out of range: $key=$idx"
        )
      }

      if (out[idx].isNotEmpty()) {
        throw IllegalStateException(
          "Duplicate label index: $idx"
        )
      }

      out[idx] = key
      count++
    }

    if (count != NUM_LABELS) {
      throw IllegalStateException(
        "Expected $NUM_LABELS labels, got $count"
      )
    }

    if (out.any { it.isEmpty() }) {
      throw IllegalStateException("Label map has missing indices")
    }

    return out
  }

  private fun loadModelFile(): MappedByteBuffer {
    val am = context.assets

    try {
      val afd = am.openFd(MODEL_ASSET)

      FileInputStream(afd.fileDescriptor).channel.use { channel ->
        return channel.map(
          FileChannel.MapMode.READ_ONLY,
          afd.startOffset,
          afd.declaredLength
        )
      }
    } catch (_: Throwable) {
      // Fall back to copying compressed assets into cache.
    }

    val cacheFile = File(
      context.cacheDir,
      "signlingo_model.tflite"
    )

    if (!cacheFile.exists() || cacheFile.length() == 0L) {
      am.open(MODEL_ASSET).use { input ->
        cacheFile.outputStream().use { output ->
          input.copyTo(output)
        }
      }
    }

    FileInputStream(cacheFile).channel.use { channel ->
      return channel.map(
        FileChannel.MapMode.READ_ONLY,
        0,
        cacheFile.length()
      )
    }
  }

  private fun predictFromFlatLandmarks(
    landmarks: List<Double>,
    frameCount: Int
  ): Map<String, Any?> {

    ensureLoaded()

    val itp = interpreter
      ?: throw IllegalStateException("Model is not loaded")

    val labelArr = labels
      ?: throw IllegalStateException("Labels are not loaded")

    if (frameCount < 1) {
      throw IllegalArgumentException("frameCount must be >= 1")
    }

    if (frameCount > MAX_FRAMES) {
      throw IllegalArgumentException(
        "frameCount must be <= $MAX_FRAMES (got $frameCount)"
      )
    }

    val expected =
      frameCount * NUM_LANDMARKS * NUM_COORDS

    if (landmarks.size != expected) {
      throw IllegalArgumentException(
        "Expected $expected landmark values for $frameCount frames, got ${landmarks.size}"
      )
    }

    var anyFinite = false

    val inputBuffer = Array(frameCount) {
      Array(NUM_LANDMARKS) {
        FloatArray(NUM_COORDS) { Float.NaN }
      }
    }

    var i = 0

    for (f in 0 until frameCount) {
      for (l in 0 until NUM_LANDMARKS) {
        for (c in 0 until NUM_COORDS) {
          val v = landmarks[i++].toFloat()

          inputBuffer[f][l][c] = v

          if (v.isFinite()) {
            anyFinite = true
          }
        }
      }
    }

    if (!anyFinite) {
      throw IllegalArgumentException(
        "Landmark sequence contains no finite coordinates"
      )
    }

    synchronized(lock) {
      val inputShape =
        if (inputIsRank4) {
          intArrayOf(
            1,
            frameCount,
            NUM_LANDMARKS,
            NUM_COORDS
          )
        } else {
          intArrayOf(
            frameCount,
            NUM_LANDMARKS,
            NUM_COORDS
          )
        }

      itp.resizeInput(0, inputShape)
      itp.allocateTensors()

      val inputObj: Any =
        if (inputIsRank4) {
          arrayOf(inputBuffer)
        } else {
          inputBuffer
        }

      // Read the actual output shape after allocating tensors.
      val outputShape = itp.getOutputTensor(0).shape()

      Log.i(
        TAG,
        "Running inference. input=${inputShape.contentToString()} output=${outputShape.contentToString()}"
      )

      // Support both [250] and [1, 250].
      val scores: FloatArray = when {
        outputShape.contentEquals(intArrayOf(NUM_LABELS)) -> {
          val output = FloatArray(NUM_LABELS)

          itp.run(inputObj, output)

          output
        }

        outputShape.contentEquals(intArrayOf(1, NUM_LABELS)) -> {
          val output = Array(1) {
            FloatArray(NUM_LABELS)
          }

          itp.run(inputObj, output)

          output[0]
        }

        else -> {
          throw IllegalStateException(
            "Unsupported inference output shape: ${outputShape.contentToString()}"
          )
        }
      }

      if (scores.size != NUM_LABELS) {
        throw IllegalStateException(
          "Model returned ${scores.size} scores instead of $NUM_LABELS"
        )
      }

      val ranked = (0 until NUM_LABELS)
        .sortedByDescending { scores[it] }

      val top = ranked.take(5).map { idx ->
        mapOf(
          "word" to labelArr[idx],
          "class_index" to idx,
          "score" to scores[idx].toDouble()
        )
      }

      val best = ranked.first()

      return mapOf(
        "success" to true,
        "word" to labelArr[best],
        "class_index" to best,
        "raw_score" to scores[best].toDouble(),
        "score_type" to "raw uncalibrated model score",
        "top_predictions" to top,
        "frames_used" to frameCount,
        "note" to "Isolated ASL word only. Raw score is not a calibrated probability."
      )
    }
  }

  private fun recognizeVideoInternal(
    videoUri: String,
    includeDiagnosticPreview: Boolean = false
  ): Map<String, Any?> {

    ensureLoaded()

    val start = SystemClock.elapsedRealtime()

    val extraction =
      VideoLandmarkExtractor(context).extract(videoUri, includeDiagnosticPreview)

    val landmarks = extraction.landmarksFlat
    val frameCount = extraction.frameCount

    val result = HashMap(
      predictFromFlatLandmarks(landmarks, frameCount)
    )

    result["processed_frames"] = frameCount
    result["video_width"] = extraction.width
    result["video_height"] = extraction.height
    result["video_duration_ms"] = extraction.durationMs

    result["extraction_ms"] =
      SystemClock.elapsedRealtime() - start

    result["landmark_layout"] =
      "face(468)+left_hand(21)+pose(33)+right_hand(21)=543; xyz; missing=NaN"

    result["frames_with_any_landmarks"] =
      extraction.framesWithAnyLandmarks

    result["frames_sampled"] =
      extraction.framesSampled

    result["frames_with_face_landmarks"] =
      extraction.framesWithFaceLandmarks

    result["frames_with_pose_landmarks"] =
      extraction.framesWithPoseLandmarks

    result["frames_with_left_hand_landmarks"] =
      extraction.framesWithLeftHandLandmarks

    result["frames_with_right_hand_landmarks"] =
      extraction.framesWithRightHandLandmarks

    result["input_shape"] =
      listOf(extraction.frameCount, NUM_LANDMARKS, NUM_COORDS)

    // Safe diagnostics for diagnosing extraction quality (no media/landmark payloads).
    result["frame_read_failures"] = extraction.frameReadFailures
    result["frames_with_face_results"] = extraction.framesWithFaceResults
    result["frames_with_pose_results"] = extraction.framesWithPoseResults
    result["frames_with_hand_results"] = extraction.framesWithHandResults
    result["hand_detections_total"] = extraction.handDetectionsTotal
    result["hand_labels_seen"] = extraction.handLabelsSeen
    result["max_frame_dim_used"] = extraction.maxFrameDimUsed
    result["target_frame_count"] = extraction.targetFrameCount
    // Per-frame hand diagnostics (no coordinates/paths/media).
    result["hand_frames"] = extraction.handFrames
    result["frames_with_zero_hands"] = extraction.framesWithZeroHands
    result["frames_with_one_hand"] = extraction.framesWithOneHand
    result["frames_with_two_hands"] = extraction.framesWithTwoHands
    result["frames_with_more_than_two_hands"] = extraction.framesWithMoreThanTwoHands
    result["frames_with_both_left_and_right_labels"] = extraction.framesWithBothLeftAndRightLabels
    result["frames_with_duplicate_hand_labels"] = extraction.framesWithDuplicateHandLabels
    result["total_left_hand_detections"] = extraction.totalLeftHandDetections
    result["total_right_hand_detections"] = extraction.totalRightHandDetections

    // Diagnostic PREVIEW ONLY - TEMPORARY.
    if (includeDiagnosticPreview) {
      result["diagnostic_preview_frames"] = extraction.diagnosticPreviewFrames
    }

    return result
  }
}
