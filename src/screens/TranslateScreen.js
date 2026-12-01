
import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';

import {
  createHistory,
  recognizeSign,
  createFavorite,
  deleteFavorite,
  getFavorites,
} from '../services/api';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

import { useAppTheme } from '../context/ThemeContext';

export default function TranslateScreen({ onBack }) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef(null);

  const [permission, requestPermission] = useCameraPermissions();

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraFacing, setCameraFacing] = useState('back');

  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const [capturedVideo, setCapturedVideo] = useState(null);
  const [recognitionResult, setRecognitionResult] = useState(null);
  const [recognitionError, setRecognitionError] = useState(null);

  const [showResult, setShowResult] = useState(false);

  const [favoriteEntry, setFavoriteEntry] = useState(null);
  const [favoriteBusy, setFavoriteBusy] = useState(false);

  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  const bottomPadding = getTabBarContentPadding(insets.bottom);

  const recognizedWord = recognitionResult?.success
    ? recognitionResult?.prediction?.word?.trim() || ''
    : '';

  // Check whether the recognized word is already saved.
  useEffect(() => {
    let active = true;

    async function syncFavoriteStatus() {
      if (!showResult || !recognizedWord || isProcessing) {
        return;
      }

      try {
        const response = await getFavorites({
          limit: 100,
          offset: 0,
        });

        if (!active) return;

        const match = (response?.items || []).find(
          (item) =>
            item.sign_label?.trim().toLowerCase() ===
            recognizedWord.toLowerCase()
        );

        setFavoriteEntry(match || null);
      } catch {
        // Favorite status check is non-blocking.
      }
    }

    syncFavoriteStatus();

    return () => {
      active = false;
    };
  }, [recognizedWord, showResult, isProcessing]);

  // Add or remove the recognized word from Favorites.
  const handleToggleFavorite = async () => {
    if (!recognizedWord || favoriteBusy) {
      return;
    }

    setFavoriteBusy(true);

    try {
      if (favoriteEntry) {
        await deleteFavorite(favoriteEntry.id);
        setFavoriteEntry(null);
      } else {
        const created = await createFavorite(recognizedWord);
        setFavoriteEntry(created);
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

    try {
      setIsRecording(true);
      setRecognitionError(null);
      setRecognitionResult(null);
      setFavoriteEntry(null);
      setCapturedVideo(null);

      const video = await cameraRef.current.recordAsync({
        maxDuration: 5,
      });

      if (!video?.uri) {
        throw new Error('No video was recorded. Please try again.');
      }

      setCapturedVideo(video.uri);
      setCameraActive(false);
      setCameraReady(false);

      setIsProcessing(true);
      setShowResult(true);

      try {
        const result = await recognizeSign(video.uri);
        setRecognitionResult(result);

        if (result?.success && result?.prediction?.word) {
          const rawScore = result.prediction.raw_score;

          const validConfidence =
            typeof rawScore === 'number' &&
            Number.isFinite(rawScore) &&
            rawScore >= 0 &&
            rawScore <= 1
              ? rawScore
              : null;

          createHistory({
            eventType: 'isolated_asl_recognition',
            resultLabel: result.prediction.word,
            confidence: validConfidence,
            metadata: {
              raw_score:
                typeof rawScore === 'number' ? rawScore : null,
              top_predictions: (result.top_predictions || []).slice(0, 3),
            },
          }).catch(() => {});
        }
      } catch (error) {
        setRecognitionError(
          error.message || 'Unable to recognize this sign.'
        );
      } finally {
        setIsProcessing(false);
      }
    } catch (error) {
      setCameraActive(false);
      setCameraReady(false);

      Alert.alert(
        'Recording Failed',
        error.message || 'Unable to record the sign. Please try again.'
      );
    } finally {
      setIsRecording(false);
    }
  };

  const tryAgain = () => {
    setShowResult(false);
    setCapturedVideo(null);
    setRecognitionResult(null);
    setRecognitionError(null);
    setFavoriteEntry(null);
    setFavoriteBusy(false);
    setIsProcessing(false);
  };

  if (showResult) {
    const predictions = recognitionResult?.top_predictions || [];

    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[
          styles.resultContent,
          {
            paddingTop: insets.top + 10,
            paddingBottom: bottomPadding,
          },
        ]}
        showsVerticalScrollIndicator={false}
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
            name="videocam"
            size={55}
            color={colors.forest}
          />

          <Text style={styles.videoStatus}>
            Video recorded successfully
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
              Analyzing your sign...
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
                    Recognized SL word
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
                        color={colors.forest}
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
                            ? colors.marigold
                            : colors.forest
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

            <Text style={styles.sectionLabel}>
              Other Possible Matches
            </Text>

            <View style={styles.alternativesContainer}>
              {predictions.length > 0 ? (
                predictions.map((item, index) => (
                  <View
                    key={`${item.class_index}-${index}`}
                    style={styles.alternativeItem}
                  >
                    <Text style={styles.alternativeNumber}>
                      {index + 1}
                    </Text>

                    <Text style={styles.alternativeWord}>
                      {item.word}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={styles.errorText}>
                  No alternative predictions available.
                </Text>
              )}
            </View>

            <Text style={styles.noteText}>
              This model currently recognizes isolated SL words from
              a vocabulary of 250 words.
            </Text>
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
              Make sure your backend is running and try recording
              the sign again.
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
    );
  }

  return (
    <View
      style={[
        styles.screen,
        styles.mainContent,
        {
          paddingTop: insets.top + 10,
          paddingBottom: bottomPadding,
        },
      ]}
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
        Keep your hands inside the frame and perform one ASL sign.
      </Text>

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
    </View>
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
      borderColor: '#D4AF37',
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
      marginBottom: 12,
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
      backgroundColor: colors.mutedSage,
      borderRadius: 13,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 20,
      gap: 8,
    },

    videoStatus: {
      color: colors.forest,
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
      color: colors.forest,
      fontSize: 13,
      fontWeight: '600',
    },

    predictionCard: {
      backgroundColor: colors.mutedSage,
      borderRadius: 13,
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
      color: colors.forest,
      fontWeight: '800',
      textTransform: 'capitalize',
      marginBottom: 5,
    },

    predictionDescription: {
      fontSize: 12,
      color: colors.forest,
    },

    // Same favorite star styling as Sign Demonstration.
    favoriteButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.softSage,
      justifyContent: 'center',
      alignItems: 'center',
    },

    favoriteStatus: {
      color: colors.deepTeal,
      fontSize: 11,
      fontWeight: '700',
      marginTop: 10,
    },

    noteText: {
      fontSize: 11,
      lineHeight: 17,
      color: colors.forest,
      marginTop: 8,
      marginBottom: 12,
    },

    alternativesContainer: {
      backgroundColor: colors.mutedSage,
      borderRadius: 13,
      paddingHorizontal: 14,
      marginBottom: 5,
    },

    alternativeItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.deepTeal,
      gap: 12,
    },

    alternativeNumber: {
      width: 25,
      height: 25,
      borderRadius: 13,
      overflow: 'hidden',
      textAlign: 'center',
      textAlignVertical: 'center',
      backgroundColor: colors.deepTeal,
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },

    alternativeWord: {
      color: colors.forest,
      fontSize: 14,
      fontWeight: '600',
      textTransform: 'capitalize',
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
