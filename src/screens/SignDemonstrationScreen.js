import React, { useState, useEffect, useRef } from 'react';
import { useEvent } from 'expo';
import {
  ActivityIndicator,
  Alert,
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoView, useVideoPlayer } from 'expo-video';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

import { useAppTheme } from '../context/ThemeContext';
import { SIGN_VIDEOS } from '../data/signVideos';
import {
  createHistoryOfflineFirst,
  createFavoriteOfflineFirst,
  deleteFavoriteOfflineFirst,
  getFavoriteBySignLabelOfflineFirst,
  syncPendingOperations,
} from '../services/offlineData';
import { useAuth } from '../context/AuthContext';

const SIGNS = ['Hello', 'All', 'Water'];

const formatTime = (seconds) => {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);

  return `${String(minutes).padStart(2, '0')}:${String(
    remainingSeconds
  ).padStart(2, '0')}`;
};

function LocalSignVideo({
  source,
  isPlaying,
  replayToken,
  styles,
  colors,
}) {
  const player = useVideoPlayer(source, (videoPlayer) => {
    videoPlayer.loop = true;
    videoPlayer.timeUpdateEventInterval = 0.25;
    videoPlayer.play();
  });

  const { status } = useEvent(player, 'statusChange', {
    status: player.status,
  });
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progressWidth, setProgressWidth] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const isMountedRef = useRef(false);
  const hasPlaybackError = status === 'error' || retryFailed;

  useEffect(() => {
    if (isPlaying) {
      player.play();
    } else {
      player.pause();
    }
  }, [isPlaying, player]);

  useEffect(() => {
    if (replayToken > 0) {
      // expo-video player is an imperative shared object; mutations are intentional.
      // eslint-disable-next-line react-hooks/immutability
      player.currentTime = 0;
      player.play();
    }
  }, [replayToken, player]);

  useEffect(() => {
    isMountedRef.current = true;

    const subscription = player.addListener('timeUpdate', (event) => {
      setCurrentTime(event.currentTime || 0);
      const nextDuration = player.duration;
      if (Number.isFinite(nextDuration)) {
        setDuration(nextDuration);
      }
    });

    return () => {
      isMountedRef.current = false;
      subscription.remove();
    };
  }, [player]);

  const handleRetry = async () => {
    setIsRetrying(true);
    setRetryFailed(false);

    try {
      await player.replaceAsync(source);
      if (isMountedRef.current) {
        player.play();
      }
    } catch {
      if (isMountedRef.current) {
        setRetryFailed(true);
      }
    } finally {
      if (isMountedRef.current) {
        setIsRetrying(false);
      }
    }
  };

  const handleSeek = (event) => {
    if (!progressWidth || !duration) {
      return;
    }

    const position = event.nativeEvent.locationX;
    const percentage = Math.max(0, Math.min(1, position / progressWidth));
    const newTime = percentage * duration;
    // eslint-disable-next-line react-hooks/immutability
    player.currentTime = newTime;
    setCurrentTime(newTime);
  };

  const progress =
    duration > 0
      ? Math.min(100, (currentTime / duration) * 100)
      : 0;

  return (
    <>
      <View style={styles.videoContainer}>
        {hasPlaybackError ? (
          <View style={styles.unavailableContainer}>
            <Ionicons
              name="videocam-off-outline"
              size={35}
              color={colors.forest}
            />

            <Text style={styles.unavailableText}>
              Unable to load video. Please check your internet connection and try again.
            </Text>

            <View style={styles.retryRow}>
              <Pressable
                style={[
                  styles.retryButton,
                  isRetrying && styles.disabledButton,
                ]}
                onPress={handleRetry}
                disabled={isRetrying}
                accessibilityRole="button"
                accessibilityLabel="Retry video"
              >
                <Ionicons
                  name="refresh"
                  size={17}
                  color={colors.deepTeal}
                />
                <Text style={styles.controlText}>
                  {isRetrying ? 'Retrying...' : 'Retry'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <VideoView
            player={player}
            style={styles.video}
            contentFit="contain"
            nativeControls={false}
            surfaceType="textureView"
          />
        )}
      </View>

      {!hasPlaybackError && (
        <View style={styles.playbackContainer}>
          <Pressable
            style={styles.progressTrack}
            onLayout={(event) => {
              setProgressWidth(event.nativeEvent.layout.width);
            }}
            onPress={handleSeek}
            accessibilityRole="adjustable"
            accessibilityLabel="Video playback progress"
          >
            <View
              style={[
                styles.progressFill,
                { width: `${progress}%` },
              ]}
            />

            <View
              style={[
                styles.progressThumb,
                { left: `${progress}%` },
              ]}
            />
          </Pressable>

          <View style={styles.timeRow}>
            <Text style={styles.timeText}>
              {formatTime(currentTime)}
            </Text>

            <Text style={styles.timeText}>
              {formatTime(duration)}
            </Text>
          </View>
        </View>
      )}
    </>
  );
}

export default function SignDemonstrationScreen({
  onBack,
  initialSign = 'Hello',
}) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [selectedSign, setSelectedSign] = useState(
    initialSign.trim() || 'Hello'
  );

  const [favoriteEntry, setFavoriteEntry] = useState(null);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [replayToken, setReplayToken] = useState(0);
  const lastRecordedSignRef = useRef('');

  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  const normalizedSign = selectedSign.trim().toLowerCase();
  const videoSource = SIGN_VIDEOS[normalizedSign];

  useEffect(() => {
    let active = true;

    async function syncFavoriteStatus() {
      const userId = user?.id == null ? null : String(user.id);
      if (!userId) return;
      try {
        const localMatch = await getFavoriteBySignLabelOfflineFirst({
          userId,
          signLabel: selectedSign.trim(),
        });
        if (!active) return;
        setFavoriteEntry(localMatch || null);
      } catch {
        // Non-blocking
      }
    }

    syncFavoriteStatus();
    if (user?.id != null) {
      syncPendingOperations(String(user.id)).catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [normalizedSign, selectedSign, user?.id]);

  useEffect(() => {
    const label = selectedSign.trim();
    const userId = user?.id == null ? null : String(user.id);
    if (!label || !userId || lastRecordedSignRef.current.toLowerCase() === normalizedSign) {
      return;
    }

    lastRecordedSignRef.current = label;
    createHistoryOfflineFirst({
      userId,
      eventType: 'text_to_sign',
      resultLabel: label,
      metadata: {
        source: 'sign_demonstration',
        has_local_video: Boolean(videoSource),
      },
    }).catch(() => {});
  }, [selectedSign, normalizedSign, videoSource, user?.id]);

  const handleToggleFavorite = async () => {
    const label = selectedSign.trim();
    const userId = user?.id == null ? null : String(user.id);
    if (!label || !userId || favoriteBusy) return;

    setFavoriteBusy(true);
    try {
      if (favoriteEntry) {
        await deleteFavoriteOfflineFirst({ userId, favoriteId: favoriteEntry.id, signLabel: label });
        setFavoriteEntry(null);
      } else {
        const result = await createFavoriteOfflineFirst({ userId, signLabel: label });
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

  const handleSelectSign = (sign) => {
    setSelectedSign(sign);
    setIsPlaying(true);
    setReplayToken(0);
  };

  const handleReplay = () => {
    setIsPlaying(true);
    setReplayToken((previous) => previous + 1);
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: insets.top + 10,
          paddingBottom: getTabBarContentPadding(insets.bottom),
        },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back to Text to Sign"
        >
          <Ionicons
            name="arrow-back"
            size={22}
            color={colors.forest}
          />
        </Pressable>

        <Pressable
          style={styles.favoriteButton}
          onPress={handleToggleFavorite}
          disabled={favoriteBusy}
          accessibilityRole="button"
          accessibilityLabel="Toggle favorite"
        >
          {favoriteBusy ? (
            <ActivityIndicator size="small" color={colors.forest} />
          ) : (
            <Ionicons
              name={favoriteEntry ? 'star' : 'star-outline'}
              size={23}
              color={favoriteEntry ? colors.marigold : colors.forest}
            />
          )}
        </Pressable>
      </View>

      <Text style={styles.screenHeading}>Sign Demonstration</Text>

      <View style={styles.demonstrationBackground}>
        <View style={styles.videoFrame}>
          {videoSource ? (
            <LocalSignVideo
              key={normalizedSign}
              source={videoSource}
              isPlaying={isPlaying}
              replayToken={replayToken}
              styles={styles}
              colors={colors}
            />
          ) : (
            <View style={styles.unavailableContainer}>
              <Ionicons
                name="videocam-off-outline"
                size={35}
                color={colors.forest}
              />

              <Text style={styles.unavailableTitle}>
                Video Not Available
              </Text>

              <Text style={styles.unavailableText}>
                No SL video is currently available for &quot;{selectedSign}&quot;. Try another supported word.
              </Text>
            </View>
          )}
        </View>

        <Text style={styles.signTitle}>{selectedSign}</Text>

        <View style={styles.controlsRow}>
          <Pressable
            style={[
              styles.controlButton,
              !videoSource && styles.disabledButton,
            ]}
            onPress={handleReplay}
            disabled={!videoSource}
          >
            <Ionicons
              name="refresh"
              size={17}
              color={videoSource ? colors.deepTeal : colors.mutedSage}
            />

            <Text style={styles.controlText}>Replay</Text>
          </Pressable>

          <Pressable
            style={[
              styles.controlButton,
              !videoSource && styles.disabledButton,
            ]}
            onPress={() => setIsPlaying(!isPlaying)}
            disabled={!videoSource}
          >
            <Ionicons
              name={isPlaying ? 'pause' : 'play'}
              size={17}
              color={videoSource ? colors.deepTeal : colors.mutedSage}
            />

            <Text style={styles.controlText}>
              {isPlaying ? 'Pause' : 'Play'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.suggestionsContainer}>
        {SIGNS.map((sign) => (
          <Pressable
            key={sign}
            style={[
              styles.suggestionChip,
              normalizedSign === sign.toLowerCase() && styles.selectedChip,
            ]}
            onPress={() => handleSelectSign(sign)}
          >
            <Text
              style={[
                styles.suggestionText,
                normalizedSign === sign.toLowerCase() && styles.selectedChipText,
              ]}
            >
              {sign}
            </Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
const createStyles = (colors, isDark) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.ivory,
    },

    content: {
      paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    },

    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 4,
    },

    backButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
    },

    favoriteButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.softSage,
      justifyContent: 'center',
      alignItems: 'center',
    },

    screenHeading: {
      color: colors.forest,
      fontSize: 23,
      fontWeight: '800',
      marginBottom: 16,
    },

    demonstrationBackground: {
      // Match Translate Result screen card background exactly (dark: colors.white/#1D2A28, light: muted sage #A3B9A0).
      backgroundColor: isDark ? colors.white : colors.mutedSage,
      borderRadius: 25,
      padding: 12,
      borderWidth: 1,
      // Same color as Replay text (colors.deepTeal).
      borderColor: colors.deepTeal,
    },

    videoFrame: {
      width: '100%',
      // Match Translate Result screen card background exactly (same theme-aware values).
      backgroundColor: isDark ? colors.white : colors.mutedSage,
      borderRadius: 22,
      padding: 10,
      borderWidth: 1.5,
      // Same color as Replay text (colors.deepTeal).
      borderColor: colors.deepTeal,
      shadowColor: '#142D4E',
      shadowOffset: {
        width: 0,
        height: 5,
      },
      shadowOpacity: 0.12,
      shadowRadius: 10,
      elevation: 5,
    },

    videoContainer: {
      width: '100%',
      height: 260,
      // Match Translate Result screen card background exactly (dark: colors.white/#1D2A28, light: muted sage #A3B9A0).
      backgroundColor: isDark ? colors.white : colors.mutedSage,
      borderRadius: 18,
      overflow: 'hidden',
      justifyContent: 'center',
      alignItems: 'center',
    },

    video: {
      width: '100%',
      height: '100%',
      borderRadius: 18,
      overflow: 'hidden',
    },

    playbackContainer: {
      paddingTop: 12,
      paddingHorizontal: 3,
      paddingBottom: 2,
    },

    progressTrack: {
      width: '100%',
      height: 5,
      borderRadius: 5,
      backgroundColor: isDark ? '#60768A' : '#D5DCCF',
      justifyContent: 'center',
    },

    progressFill: {
      height: 5,
      borderRadius: 5,
      backgroundColor: '#236B65',
    },

    progressThumb: {
      position: 'absolute',
      width: 11,
      height: 11,
      borderRadius: 6,
      backgroundColor: '#236B65',
      marginLeft: -5.5,
      borderWidth: 1.5,
      borderColor: '#FFF9F0',
    },

    timeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 7,
    },

    timeText: {
      color: colors.forest,
      fontSize: 10,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },

    unavailableContainer: {
      padding: 20,
      alignItems: 'center',
    },

    unavailableTitle: {
      color: colors.forest,
      fontSize: 15,
      fontWeight: '800',
      marginTop: 10,
    },

    unavailableText: {
      color: colors.forest,
      fontSize: 12,
      textAlign: 'center',
      marginTop: 7,
      lineHeight: 18,
    },

    retryRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      marginTop: 17,
    },

    retryButton: {
      minWidth: 120,
      height: 40,
      paddingHorizontal: 16,
      borderWidth: 1,
      borderColor: colors.deepTeal,
      borderRadius: 22,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      backgroundColor: isDark ? colors.white : 'transparent',
    },

    signTitle: {
      color: colors.forest,
      fontSize: 19,
      fontWeight: '800',
      marginTop: 16,
    },

    controlsRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 12,
      marginTop: 17,
    },

    controlButton: {
      flex: 1,
      height: 40,
      borderWidth: 1,
      borderColor: colors.deepTeal,
      borderRadius: 22,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      backgroundColor: isDark ? colors.white : 'transparent',
    },

    controlText: {
      color: colors.deepTeal,
      fontSize: 12,
      fontWeight: '700',
    },

    disabledButton: {
      opacity: 0.5,
    },

    suggestionsContainer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-start',
      gap: 8,
      marginTop: 17,
    },

    suggestionChip: {
      backgroundColor: colors.marigold,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 20,
    },

    selectedChip: {
      backgroundColor: '#173F3B',
    },

    suggestionText: {
      color: isDark ? '#173F3B' : colors.forest,
      fontSize: 11,
      fontWeight: '700',
    },

    selectedChipText: {
      color: '#FFFFFF',
    },
  });


