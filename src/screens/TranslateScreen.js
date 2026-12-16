import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Image,
  Switch,
  Platform,
  StatusBar as RNStatusBar,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import {
  createHistoryOfflineFirst,
  createFavoriteOfflineFirst,
  deleteFavoriteOfflineFirst,
  getFavoriteBySignLabelOfflineFirst,
  syncPendingOperations,
} from '../services/offlineData';
import { useAuth } from '../context/AuthContext';
import {
  isOnDeviceRecognitionAvailable,
  recognizeVideoOnDevice,
} from '../services/onDeviceAslRecognition';
import {
  cleanupRecognitionTempFiles,
  deleteTempVideoAsync,
  moveToPrivateTempAsync,
} from '../services/recognitionPrivacy';

import {
  COLORS,
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

import { useAppTheme } from '../context/ThemeContext';

export default function TranslateScreen({ onBack }) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef(null);
  const processingVideoRef = useRef(null);
  const { user } = useAuth();

  // Decoded frame preview.
  // Tracks mount/focus so an in-flight recognition can never restore previews
  // after the screen lost focus or unmounted.
  const previewGuardRef = useRef({ mounted: true, focused: false, generation: 0 });

  const [permission, requestPermission] = useCameraPermissions();

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraFacing, setCameraFacing] = useState('back');

  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const [recognitionResult, setRecognitionResult] = useState(null);
  const [recognitionError, setRecognitionError] = useState(null);

  const [showResult, setShowResult] = useState(false);

  // Decoded frame preview.
  const [includeDiagnosticPreview, setIncludeDiagnosticPreview] = useState(false);
  const [diagnosticPreviewFrames, setDiagnosticPreviewFrames] = useState([]);

  const [favoriteEntry, setFavoriteEntry] = useState(null);
  const [favoriteBusy, setFavoriteBusy] = useState(false);

  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  const bottomPadding = getTabBarContentPadding(0);

  // Safety net for builds where safe-area insets report 0 while the status bar
  // is still translucent: land on max(inset, real status bar height), never double.
  const statusBarFallback =
    Platform.OS === 'android'
      ? Math.max(0, (RNStatusBar.currentHeight || 0) - insets.top)
      : 0;

  const recognizedWord = recognitionResult?.success
    ? recognitionResult?.prediction?.word?.trim() || ''
    : '';

  // Best-effort cleanup for abandoned temp recordings (privacy requirement).
  useEffect(() => {
    cleanupRecognitionTempFiles().catch(() => {});
    return () => {
      const pending = processingVideoRef.current;
      if (pending) {
        deleteTempVideoAsync(pending).catch(() => {});
        processingVideoRef.current = null;
      }
    };
  }, []);

  // Decoded frame preview.
  // Clear in-memory previews when leaving/blurring the Translate screen and
  // invalidate any recognition run that started before that blur.
  useEffect(() => {
    const guard = previewGuardRef.current;
    guard.mounted = true;
    return () => {
      guard.mounted = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      previewGuardRef.current.focused = true;
      return () => {
        const guard = previewGuardRef.current;
        guard.focused = false;
        // Any blur invalidates previews from recognition runs started before it.
        guard.generation += 1;
        setDiagnosticPreviewFrames([]);
      };
    }, [])
  );

  // Check whether the recognized word is already saved (local-first).
  useEffect(() => {
    let active = true;

    async function syncFavoriteStatus() {
      if (!showResult || !recognizedWord || isProcessing) {
        return;
      }
      const userId = user?.id == null ? null : String(user.id);
      if (!userId) return;

      try {
        const match = await getFavoriteBySignLabelOfflineFirst({
          userId,
          signLabel: recognizedWord,
        });
        if (!active) return;
        setFavoriteEntry(match || null);
      } catch {
        // Favorite status check is non-blocking.
      }
    }

    syncFavoriteStatus();
    if (user?.id != null) {
      syncPendingOperations(String(user.id)).catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [recognizedWord, showResult, isProcessing, user?.id]);

  // Add or remove the recognized word from Favorites (offline-first).
  const handleToggleFavorite = async () => {
    if (!recognizedWord || favoriteBusy) {
      return;
    }
    const userId = user?.id == null ? null : String(user.id);
    if (!userId) return;

    setFavoriteBusy(true);

    try {
      if (favoriteEntry) {
        await deleteFavoriteOfflineFirst({ userId, favoriteId: favoriteEntry.id, signLabel: recognizedWord });
        setFavoriteEntry(null);
      } else {
        const result = await createFavoriteOfflineFirst({ userId, signLabel: recognizedWord });
        setFavoriteEntry(result?.created || null);
      }
    } catch (error) {
      Alert.alert(
        'Favorites Error',
        error?.message || 'Unable to update favorites right now.'
      );
    } finally {
      setFavoriteBusy(false);
    }
  };

  const startCamera = async () => {
    try {
      if (!permission?.granted) {
        const result = await requestPermission();

        if (!result.granted) {
          Alert.alert(
            'Camera Permission Required',
            'Please allow camera access to use Sign to Text.'
          );
          return;
        }
      }

      if (!isOnDeviceRecognitionAvailable()) {
        Alert.alert(
          'On-Device Recognition Unavailable',
          'This build does not include the local SL recognition module. A native Android development/EAS build is required. Recorded videos are never uploaded to the server.'
        );
      }

      setCameraReady(false);
      setCameraActive(true);
    } catch (error) {
      Alert.alert(
        'Camera Error',
        error.message || 'Unable to start the camera.'
      );
    }
  };

  const stopCamera = () => {
    if (isRecording && cameraRef.current) {
      cameraRef.current.stopRecording();
      return;
    }

    setCameraActive(false);
    setCameraReady(false);
  };

  const switchCamera = () => {
    if (isRecording) {
      return;
    }

    setCameraReady(false);

    setCameraFacing((current) =>
      current === 'back' ? 'front' : 'back'
    );
  };

  const recordSign = async () => {
    if (!cameraRef.current || !cameraReady || isRecording) {
      return;
    }

    let tempVideoUri = null;
    // Capture the current focus generation; a blur during recognition changes it.
    const previewGenerationAtStart = previewGuardRef.current.generation;

    try {
      setIsRecording(true);
      setRecognitionError(null);
      setRecognitionResult(null);
      setDiagnosticPreviewFrames([]);
      setFavoriteEntry(null);

      const video = await cameraRef.current.recordAsync({
        maxDuration: 5,
      });

      if (!video?.uri) {
        throw new Error('No video was recorded. Please try again.');
      }

      // Move recording into app-private temp storage with a known prefix.
      // The original camera temp file is removed when possible.
      tempVideoUri = await moveToPrivateTempAsync(video.uri);
      processingVideoRef.current = tempVideoUri;

      setCameraActive(false);
      setCameraReady(false);

      setIsProcessing(true);
      setShowResult(true);

      if (!isOnDeviceRecognitionAvailable()) {
        throw Object.assign(
          new Error(
            'On-device recognition is not available in this build. The recording was not uploaded.'
          ),
          { code: 'on_device_unavailable' }
        );
      }

      // LOCAL ONLY: landmark extraction + TFLite inference run on-device.
      // No video/frame/landmark data is uploaded to any server.
      const result = await recognizeVideoOnDevice(tempVideoUri, {
        includeDiagnosticPreview,
      });
      // Decoded frame preview: keep preview bytes out of the stored result.
      const {
        diagnostic_preview_frames: previewFrames,
        ...recognitionResultForState
      } = result || {};
      setRecognitionResult(recognitionResultForState);

      // Guard: discard previews if the screen blurred/unmounted while recognition ran.
      const previewGuard = previewGuardRef.current;
      const previewStillValid =
        previewGuard.mounted &&
        previewGuard.focused &&
        previewGuard.generation === previewGenerationAtStart;
      setDiagnosticPreviewFrames(
        previewStillValid && Array.isArray(previewFrames) ? previewFrames : []
      );

      if (result?.success && result?.prediction?.word) {
        const rawScore = result.prediction.raw_score;

        // Do NOT store confidence unless it's a real calibrated 0..1 probability.
        // Raw model scores are not calibrated probabilities. Never persist video/frames/paths.
        const userId = user?.id == null ? null : String(user.id);
        if (userId) {
          createHistoryOfflineFirst({
            userId,
            eventType: 'isolated_asl_recognition',
            resultLabel: result.prediction.word,
            metadata: {
              raw_score: typeof rawScore === 'number' ? rawScore : null,
              top_predictions: (result.top_predictions || []).slice(0, 3),
              source: 'on_device_recognition',
              on_device: true,
              video_uploaded: false,
            },
          }).catch(() => {});
        }
      }
    } catch (error) {
      setCameraActive(false);
      setCameraReady(false);

      const code = error?.code || '';
      const message = String(error?.message || '');

      if (code === 'on_device_unavailable') {
        setRecognitionError(
          'On-device recognition is not available in this build. The recording was processed locally only and was not uploaded to any server. Install a native Android development/EAS build that includes the SignLingo recognition module.'
        );
      } else if (message.toLowerCase().includes('no face/hand/pose landmarks')) {
        setRecognitionError(
          'No hands/pose landmarks were detected. Keep your upper body and hands clearly inside the frame, use good lighting, and try one isolated SL sign again. The recording was not uploaded.'
        );
      } else if (message.toLowerCase().includes('no readable frames')) {
        setRecognitionError(
          'The recording could not be read for local processing. Please try again. The recording was not uploaded.'
        );
      } else {
        setRecognitionError(
          (error?.message || 'Unable to recognize this sign on this device.') +
            ' The recording was not uploaded to any server.'
        );
      }
      setShowResult(true);
    } finally {
      setIsRecording(false);
      setIsProcessing(false);
      // Privacy requirement: always delete temp recording after processing.
      const toDelete = tempVideoUri || processingVideoRef.current;
      processingVideoRef.current = null;
      if (toDelete) {
        deleteTempVideoAsync(toDelete).catch(() => {});
      }
    }
  };

  const tryAgain = () => {
    setShowResult(false);
    setRecognitionResult(null);
    setDiagnosticPreviewFrames([]);
    setRecognitionError(null);
    setFavoriteEntry(null);
    setFavoriteBusy(false);
    setIsProcessing(false);
  };

  if (showResult) {
    const predictions = recognitionResult?.top_predictions || [];

    return (
      <SafeAreaView
        style={[
          styles.screen,
          statusBarFallback > 0 && { paddingTop: statusBarFallback },
        ]}
        edges={['top', 'bottom']}
      >
        <ScrollView
          style={styles.screen}
          contentContainerStyle={[
            styles.resultContent,
            {
              paddingTop: 12,
              paddingBottom: bottomPadding + 8,
              flexGrow: 1,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        <View style={styles.resultHeader}>
          <Pressable
            style={styles.backButton}
            onPress={tryAgain}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons
              name="arrow-back"
              size={22}
              color={colors.forest}
            />
          </Pressable>

          <Text style={styles.title}>Result</Text>
        </View>

        <Text style={styles.sectionLabel}>Recording Status</Text>

        <View style={styles.capturedSign}>
          <Ionicons
            name={isProcessing ? 'hourglass-outline' : recognitionResult?.success ? 'checkmark-circle-outline' : 'videocam-off-outline'}
            size={55}
            color={isDark ? '#F8F6EF' : COLORS.forest}
          />

          <Text style={styles.videoStatus}>
            {isProcessing
              ? 'Processing locally on your device...'
              : recognitionResult?.success
                ? 'Processed on device (not uploaded)'
                : 'Local processing did not complete'}
          </Text>
        </View>

        <Text style={styles.sectionLabel}>Recognized Text</Text>

        {isProcessing ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator
              size="large"
              color={colors.deepTeal}
            />

            <Text style={styles.loadingText}>
              Analyzing your sign on this device...
            </Text>
            <Text style={styles.noteText}>
              Your recording stays on this device and is deleted after processing.
            </Text>
          </View>
        ) : recognitionResult?.success ? (
          <>
            <View style={styles.predictionCard}>
              <View style={styles.recognizedWordRow}>
                <View style={styles.recognizedWordContainer}>
                  <Text style={styles.recognizedText}>
                    {recognizedWord || 'No prediction'}
                  </Text>

                  <Text style={styles.predictionDescription}>
                    Recognized SL Word
                  </Text>
                </View>

                {recognizedWord ? (
                  <Pressable
                    style={styles.favoriteButton}
                    onPress={handleToggleFavorite}
                    disabled={favoriteBusy}
                    accessibilityRole="button"
                    accessibilityLabel={
                      favoriteEntry
                        ? 'Remove from favorites'
                        : 'Add to favorites'
                    }
                  >
                    {favoriteBusy ? (
                      <ActivityIndicator
                        size="small"
                        color={isDark ? '#F8F6EF' : COLORS.forest}
                      />
                    ) : (
                      <Ionicons
                        name={
                          favoriteEntry
                            ? 'star'
                            : 'star-outline'
                        }
                        size={23}
                        color={
                          favoriteEntry
                            ? COLORS.marigold
                            : (isDark ? '#F8F6EF' : COLORS.forest)
                        }
                      />
                    )}
                  </Pressable>
                ) : null}
              </View>

              {favoriteEntry ? (
                <Text style={styles.favoriteStatus}>
                  Added to Favorites
                </Text>
              ) : null}
            </View>

            {predictions.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>Other possible matches</Text>
                <View style={styles.alternativesContainer}>
                  {predictions.map((item, index) => (
                    <View
                      key={`${item.class_index}-${index}`}
                      style={styles.alternativeItem}
                    >
                      <Text style={styles.alternativeNumber}>{index + 1}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.alternativeWord}>{item.word}</Text>
                        {typeof item.score === 'number' && Number.isFinite(item.score) ? (
                          <Text style={styles.scoreText}>Raw score: {item.score.toFixed(4)}</Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            <Text style={styles.noteText}>
              This recognizes isolated SL words only (not continuous sentences). Raw model scores are uncalibrated and are not confidence percentages.
            </Text>
            <Text style={styles.noteText}>
              Privacy: the recording was processed on this device and was not uploaded to any server.
            </Text>

            {/* Decoded frame preview: in-memory images only; never saved or uploaded. */}
            {diagnosticPreviewFrames.length > 0 ? (
              <View style={styles.previewCard}>
                {diagnosticPreviewFrames.map((frame, index) => (
                  <View
                    key={`${frame?.frame_index ?? index}-${frame?.label ?? 'frame'}`}
                    style={styles.previewFrameBlock}
                  >
                    <Image
                      source={{ uri: frame.data_uri }}
                      style={styles.previewImage}
                      resizeMode="contain"
                      accessibilityLabel={`Decoded ${frame?.label || 'frame'} frame`}
                    />
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : (
          <View style={styles.errorCard}>
            <Ionicons
              name="alert-circle-outline"
              size={28}
              color="#B45353"
            />

            <Text style={styles.errorText}>
              {recognitionError || 'Recognition could not be completed.'}
            </Text>

            <Text style={styles.noteText}>
              Local recognition only: your recording is never uploaded. If on-device recognition is unavailable in this build, use a native Android build that includes the SignLingo recognition module.
            </Text>
          </View>
        )}

        <Pressable
          style={styles.outlineButton}
          onPress={tryAgain}
        >
          <Ionicons
            name="refresh"
            size={18}
            color={colors.deepTeal}
          />

          <Text style={styles.outlineButtonText}>
            Try Again
          </Text>
        </Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[
        styles.screen,
        statusBarFallback > 0 && { paddingTop: statusBarFallback },
      ]}
      edges={['top', 'bottom']}
    >
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[
          styles.mainContent,
          {
            paddingTop: 10,
            paddingBottom: bottomPadding,
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
      <Pressable
        style={styles.screenBackButton}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Back to dashboard"
      >
        <Ionicons
          name="arrow-back"
          size={22}
          color={colors.forest}
        />
      </Pressable>

      <View style={styles.titleRow}>
        <Text style={styles.title}>Sign to Text</Text>
      </View>

      <View style={styles.cameraBoundary}>
        <View style={styles.cameraContainer}>
          {cameraActive ? (
            <>
              <CameraView
                key={cameraFacing}
                ref={cameraRef}
                style={styles.cameraPreview}
                facing={cameraFacing}
                mode="video"
                mute={true}
                videoQuality="480p"
                onCameraReady={() => setCameraReady(true)}
                onMountError={(event) => {
                  Alert.alert(
                    'Camera Error',
                    event.message || 'Unable to open the camera.'
                  );
                  setCameraActive(false);
                  setCameraReady(false);
                }}
              />

              {isRecording ? (
                <>
                  <View style={styles.recordingGuide} pointerEvents="none" />
                  <View style={styles.recordingBadge} pointerEvents="none">
                    <View style={styles.recordingDot} />
                    <Text style={styles.recordingText}>REC</Text>
                  </View>
                </>
              ) : null}

              {!isRecording && (
                <Pressable
                  style={styles.cameraSwitchButton}
                  onPress={switchCamera}
                  accessibilityRole="button"
                  accessibilityLabel={
                    cameraFacing === 'back'
                      ? 'Switch to front camera'
                      : 'Switch to back camera'
                  }
                >
                  <Ionicons
                    name="camera-reverse-outline"
                    size={25}
                    color="#FFFFFF"
                  />
                </Pressable>
              )}
            </>
          ) : (
            <View style={styles.cameraPlaceholder}>
              <Ionicons
                name="camera-outline"
                size={48}
                color={isDark ? colors.forest : '#FFFFFF'}
              />

              <Text style={styles.cameraPlaceholderText}>
                Camera is not active
              </Text>
            </View>
          )}
        </View>
      </View>

      <Text style={styles.instruction}>
        Keep your hands inside the frame and perform one SL sign.
      </Text>
      <Text style={styles.privacyText}>
        Privacy: video is processed on-device and never uploaded.
      </Text>

      {/* Optional: show decoded frames on the result screen. Memory only. */}
      <View style={styles.previewToggleRow}>
        <View style={styles.previewToggleTextContainer}>
          <Text style={styles.previewToggleTitle}>
            Decoded Frame Preview
          </Text>
          <Text style={styles.previewToggleText}>
            Only show early, middle, and late frames from your recording.
          </Text>
        </View>
        <Switch
          value={includeDiagnosticPreview}
          onValueChange={(value) => {
            setIncludeDiagnosticPreview(value);
            if (!value) {
              setDiagnosticPreviewFrames([]);
            }
          }}
          disabled={isRecording}
          trackColor={{ false: colors.mutedSage, true: colors.deepTeal }}
          thumbColor={isDark ? '#F3F6F2' : colors.white}
          ios_backgroundColor={colors.mutedSage}
          accessibilityLabel="Decoded Frame Preview"
        />
      </View>

      {cameraActive ? (
        <View style={styles.cameraActions}>
          {isRecording ? (
            <Pressable
              style={styles.primaryButton}
              onPress={stopCamera}
            >
              <Ionicons
                name="stop-circle-outline"
                size={19}
                color="#FFFFFF"
              />

              <Text style={styles.primaryButtonText}>
                Stop & Recognize
              </Text>
            </Pressable>
          ) : (
            <Pressable
              style={[
                styles.primaryButton,
                !cameraReady && styles.disabledButton,
              ]}
              onPress={recordSign}
              disabled={!cameraReady}
            >
              <Ionicons
                name="videocam"
                size={19}
                color="#FFFFFF"
              />

              <Text style={styles.primaryButtonText}>
                {cameraReady
                  ? 'Record Sign (5 Seconds)'
                  : 'Preparing Camera...'}
              </Text>
            </Pressable>
          )}

          {!isRecording && (
            <Pressable
              style={styles.secondaryButton}
              onPress={stopCamera}
            >
              <Text style={styles.secondaryButtonText}>
                Close Camera
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        <Pressable
          style={styles.primaryButton}
          onPress={startCamera}
        >
          <Ionicons
            name="camera-outline"
            size={18}
            color="#FFFFFF"
          />

          <Text style={styles.primaryButtonText}>
            Start Camera
          </Text>
        </Pressable>
      )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.ivory,
    },

    mainContent: {
      paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    },

    resultContent: {
      paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    },

    screenBackButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
      marginBottom: 4,
      alignSelf: 'flex-start',
    },

    titleRow: {
      width: '100%',
      alignItems: 'flex-start',
      marginBottom: 16,
    },

    title: {
      fontSize: 23,
      fontWeight: '800',
      color: colors.forest,
    },

    cameraBoundary: {
      width: '100%',
      height: 384,
      padding: 5,
      borderRadius: 21,
      borderWidth: 2,
      // Dark Mode outer boundary matches bottom nav bar color (COLORS.forest / #173F3B). Light Mode unchanged.
      borderColor: isDark ? COLORS.forest : '#D4AF37',
      backgroundColor: isDark ? colors.ivory : '#FFF9F0',
    },

    cameraContainer: {
      flex: 1,
      width: '100%',
      backgroundColor: isDark ? colors.softSage : colors.deepTeal,
      borderRadius: 14,
      padding: 12,
      overflow: 'hidden',
      justifyContent: 'center',
      alignItems: 'center',
    },

    cameraPreview: {
      width: '100%',
      height: '100%',
      borderRadius: 12,
    },

    cameraSwitchButton: {
      position: 'absolute',
      top: 22,
      right: 22,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 2,
    },

    // Visual-only recording guide; does not affect capture or recognition.
    // Rectangular (no corner radius) so Android renders the dashed border.
    recordingGuide: {
      position: 'absolute',
      top: 12,
      left: 12,
      right: 12,
      bottom: 12,
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: colors.marigold,
      zIndex: 3,
    },

    // REC badge: top-right inside the preview, clear of the dashed guide.
    recordingBadge: {
      position: 'absolute',
      top: 22,
      right: 22,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      zIndex: 4,
    },

    recordingDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#FF3B30',
    },

    recordingText: {
      color: '#FFFFFF',
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 0.8,
    },

    cameraPlaceholder: {
      flex: 1,
      width: '100%',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 12,
    },

    cameraPlaceholderText: {
      color: isDark ? colors.forest : '#FFFFFF',
      fontSize: 13,
      fontWeight: '600',
    },

    instruction: {
      fontSize: 11,
      color: colors.forest,
      textAlign: 'center',
      marginTop: 15,
      marginBottom: 4,
    },
    privacyText: {
      fontSize: 10,
      color: colors.deepTeal,
      textAlign: 'center',
      marginBottom: 12,
      fontWeight: '600',
    },

    // Optional decoded-frame preview toggle, styled after the Settings rows.
    previewToggleRow: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 14,
      marginBottom: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#E8E9E1',
      backgroundColor: colors.white,
    },

    previewToggleTextContainer: {
      flex: 1,
    },

    previewToggleTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.forest,
    },

    previewToggleText: {
      fontSize: 10,
      lineHeight: 15,
      color: colors.deepTeal,
      marginTop: 2,
    },

    primaryButton: {
      width: '100%',
      minHeight: 43,
      backgroundColor: '#236B65',
      borderRadius: 25,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
    },

    disabledButton: {
      opacity: 0.55,
    },

    primaryButtonText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },

    cameraActions: {
      gap: 10,
    },

    secondaryButton: {
      width: '100%',
      height: 43,
      borderWidth: 1,
      borderColor: colors.deepTeal,
      borderRadius: 25,
      justifyContent: 'center',
      alignItems: 'center',
    },

    secondaryButtonText: {
      color: colors.deepTeal,
      fontSize: 12,
      fontWeight: '700',
    },

    resultHeader: {
      flexDirection: 'column',
      alignItems: 'flex-start',
      gap: 4,
      marginBottom: 22,
    },

    backButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
    },

    sectionLabel: {
      fontSize: 13,
      color: colors.forest,
      fontWeight: '700',
      marginBottom: 9,
    },

    capturedSign: {
      height: 135,
      // Dark Mode: exact same background as Dashboard Recent individual cards (colors.white => #1D2A28).
      backgroundColor: isDark ? colors.white : COLORS.mutedSage,
      borderRadius: 13,
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? '#354642' : 'transparent',
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 20,
      gap: 8,
    },

    videoStatus: {
      color: isDark ? '#F8F6EF' : COLORS.forest,
      fontSize: 12,
      fontWeight: '600',
    },

    loadingContainer: {
      minHeight: 110,
      justifyContent: 'center',
      alignItems: 'center',
      gap: 12,
    },

    loadingText: {
      color: isDark ? '#F8F6EF' : COLORS.forest,
      fontSize: 13,
      fontWeight: '600',
    },

    predictionCard: {
      // Dark Mode: exact same background as Dashboard Recent individual cards (colors.white => #1D2A28).
      backgroundColor: isDark ? colors.white : COLORS.mutedSage,
      borderRadius: 13,
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? '#354642' : 'transparent',
      padding: 18,
      marginBottom: 20,
    },

    recognizedWordRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },

    recognizedWordContainer: {
      flex: 1,
    },

    recognizedText: {
      fontSize: 25,
      color: isDark ? '#F8F6EF' : COLORS.forest,
      fontWeight: '800',
      textTransform: 'capitalize',
      marginBottom: 5,
    },

    predictionDescription: {
      fontSize: 12,
      color: isDark ? '#A3B9A0' : COLORS.forest,
    },

    // Same favorite star styling as Sign Demonstration.
    favoriteButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: isDark ? '#334155' : COLORS.softSage,
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? '#60768A' : 'transparent',
      justifyContent: 'center',
      alignItems: 'center',
    },

    favoriteStatus: {
      color: isDark ? '#A3B9A0' : COLORS.deepTeal,
      fontSize: 11,
      fontWeight: '700',
      marginTop: 10,
    },

    noteText: {
      fontSize: 11,
      lineHeight: 17,
      color: colors.forest,
      marginTop: 8,
      marginBottom: 4,
    },

    // Decoded frame preview.
    previewCard: {
      backgroundColor: colors.softSage,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginTop: 10,
      marginBottom: 6,
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#CFDCCB',
      gap: 8,
    },

    previewFrameBlock: {
      gap: 4,
    },

    previewImage: {
      width: '100%',
      height: 140,
      borderRadius: 8,
      backgroundColor: colors.deepTeal,
    },

    alternativesContainer: {
      // Dark Mode: exact same background as Dashboard Recent individual cards (colors.white => #1D2A28).
      backgroundColor: isDark ? colors.white : COLORS.mutedSage,
      borderRadius: 13,
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? '#354642' : 'transparent',
      paddingHorizontal: 14,
      marginBottom: 5,
    },

    alternativeItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      borderBottomWidth: 0.5,
      borderBottomColor: isDark ? '#354642' : COLORS.deepTeal,
      gap: 12,
    },

    alternativeNumber: {
      width: 25,
      height: 25,
      borderRadius: 13,
      overflow: 'hidden',
      textAlign: 'center',
      textAlignVertical: 'center',
      backgroundColor: isDark ? '#334155' : COLORS.deepTeal,
      color: isDark ? '#F8F6EF' : '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },

    alternativeWord: {
      color: isDark ? '#F8F6EF' : COLORS.forest,
      fontSize: 14,
      fontWeight: '600',
      textTransform: 'capitalize',
    },
    scoreText: {
      color: isDark ? '#A3B9A0' : COLORS.deepTeal,
      fontSize: 10,
      marginTop: 2,
    },

    errorCard: {
      backgroundColor: colors.mutedSage,
      borderRadius: 13,
      padding: 18,
      marginBottom: 18,
      gap: 10,
    },

    errorText: {
      fontSize: 13,
      color: '#B45353',
      fontWeight: '600',
      lineHeight: 19,
    },

    outlineButton: {
      width: '100%',
      height: 43,
      borderWidth: 1,
      borderColor: colors.deepTeal,
      borderRadius: 22,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      marginBottom: 17,
    },

    outlineButtonText: {
      color: colors.deepTeal,
      fontSize: 12,
      fontWeight: '600',
    },
  });
