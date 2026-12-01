
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';

import {
  checkBackendHealth,
  getHistory,
  getRecognitionStatus,
  getTranslationStatus,
} from '../services/api';
import { SIGN_VIDEOS } from '../data/signVideos';
import {
  computeDaysActive,
  formatEventTypeIcon,
  formatEventTypeLabel,
  formatTimestamp,
} from '../utils/formatters';

function getLocalDateKey() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function getDailySign(dateKey) {
  const availableSigns = Object.entries(SIGN_VIDEOS)
    .filter(([, url]) => typeof url === 'string' && url.length > 0)
    .sort(([first], [second]) => first.localeCompare(second));

  if (availableSigns.length === 0) {
    return null;
  }

  const [year, month, day] = dateKey.split('-').map(Number);
  const dayNumber = Math.floor(
    Date.UTC(year, month - 1, day) / 86400000
  );

  const index =
    ((dayNumber % availableSigns.length) + availableSigns.length) %
    availableSigns.length;

  const [word, videoUrl] = availableSigns[index];

  return { word, videoUrl };
}

function ConversionCard({
  title,
  firstIcon,
  secondIcon,
  subtitle,
  onPress,
  colors,
  styles,
}) {
  return (
    <Pressable
      style={[
        styles.shortcutCard,
        { backgroundColor: colors.softSage },
      ]}
      onPress={onPress}
    >
      <Text style={[styles.shortcutTitle, { color: colors.forest }]}>
        {title}
      </Text>

      <View style={styles.conversionVisual}>
        <Ionicons name={firstIcon} size={25} color={colors.forest} />
        <Ionicons name="arrow-forward" size={17} color={colors.deepTeal} />
        <Ionicons name={secondIcon} size={25} color={colors.forest} />
      </View>

      <Text style={[styles.shortcutSubtitle, { color: colors.deepTeal }]}>
        {subtitle}
      </Text>
    </Pressable>
  );
}

export default function HomeScreen() {
  const navigation = useNavigation();
  const tabBarHeight = useBottomTabBarHeight();
  const { colors, isDark } = useAppTheme();
  const { user } = useAuth();

  const [recentItems, setRecentItems] = useState([]);
  const [loadingRecent, setLoadingRecent] = useState(true);
  const [recentError, setRecentError] = useState('');
  const [dailyDateKey, setDailyDateKey] = useState(getLocalDateKey);

  const styles = createStyles(colors, isDark);

  const dailySign = getDailySign(dailyDateKey);

  const dailyPlayer = useVideoPlayer(
    dailySign?.videoUrl || null,
    (player) => {
      player.loop = true;
      player.muted = true;
      player.play();
    }
  );

  useEffect(() => {
    async function checkStatus() {
      try {
        await Promise.all([
          checkBackendHealth(),
          getRecognitionStatus(),
          getTranslationStatus(),
        ]);
      } catch {
        // Backend status check is non-blocking
      }
    }

    checkStatus();
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setDailyDateKey(getLocalDateKey());
      }
    });

    return () => subscription.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      setDailyDateKey(getLocalDateKey());

      async function loadRecentHistory() {
        setLoadingRecent(true);
        setRecentError('');

        try {
          const response = await getHistory({ limit: 2, offset: 0 });

          if (active) {
            setRecentItems(response?.items || []);
          }
        } catch (error) {
          if (active) {
            setRecentError(
              error?.message || 'Unable to load recent activity.'
            );
          }
        } finally {
          if (active) {
            setLoadingRecent(false);
          }
        }
      }

      loadRecentHistory();

      return () => {
        active = false;
      };
    }, [])
  );

  const displayName = user?.display_name || user?.full_name || 'Learner';
  const daysActive = computeDaysActive(user?.created_at);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: tabBarHeight + 12 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Assalam o Alaikum,</Text>
          <Text style={styles.name}>{displayName}</Text>
        </View>

        <View style={styles.dayBadge}>
          <Text style={styles.dayText}>Day {daysActive}</Text>
        </View>
      </View>

      {/* Sign of the Day */}
      <View style={styles.signCard}>
        <Text style={styles.cardLabel}>Sign of the day</Text>

        {dailySign ? (
          <>
            <View style={styles.videoFrame}>
              <View style={styles.videoContainer}>
                <VideoView
                  player={dailyPlayer}
                  style={styles.signVideo}
                  contentFit="contain"
                  nativeControls={false}
                  surfaceType="textureView"
                />
              </View>
            </View>

            <Text style={styles.signTitle}>
              {dailySign.word.charAt(0).toUpperCase() +
                dailySign.word.slice(1)}
            </Text>
          </>
        ) : (
          <View style={styles.videoUnavailable}>
            <Text style={styles.videoUnavailableText}>
              Sign video is currently unavailable.
            </Text>
          </View>
        )}
      </View>

      {/* Translation shortcuts */}
      <View style={styles.shortcutsRow}>
        <ConversionCard
          title="Sign to Text"
          firstIcon="hand-left-outline"
          secondIcon="document-text-outline"
          subtitle="Use camera"
          colors={colors}
          styles={styles}
          onPress={() => navigation.navigate('Translate')}
        />

        <ConversionCard
          title="Text to Sign"
          firstIcon="document-text-outline"
          secondIcon="hand-left-outline"
          subtitle="Watch SL"
          colors={colors}
          styles={styles}
          onPress={() =>
            navigation.navigate('Translate', {
              openTextToSign: true,
            })
          }
        />
      </View>

      {/* Recent Activity */}
      <View style={styles.recentCard}>
        <Text style={styles.recentHeading}>Recent</Text>

        {loadingRecent && recentItems.length === 0 ? (
          <View style={styles.recentEmptyState}>
            <ActivityIndicator size="small" color={colors.deepTeal} />
          </View>
        ) : recentError ? (
          <Text style={styles.recentStateText}>{recentError}</Text>
        ) : recentItems.length > 0 ? (
          <View style={styles.recentList}>
            {recentItems.map((item) => (
              <Pressable
                key={item.id}
                style={styles.historyCard}
                onPress={() => navigation.navigate('History')}
              >
                <View style={styles.historyIcon}>
                  <Ionicons
                    name={formatEventTypeIcon(item.event_type)}
                    size={21}
                    color={colors.deepTeal}
                  />
                </View>

                <View style={styles.historyDetails}>
                  <Text style={styles.historyTitle}>
                    {item.result_label}
                  </Text>

                  <Text style={styles.historyDate}>
                    {formatTimestamp(item.created_at)}
                  </Text>
                </View>

                <View style={styles.savedLabel}>
                  <Text style={styles.savedText}>
                    {formatEventTypeLabel(item.event_type)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text style={styles.recentStateText}>
            No recent translations yet. Try Sign to Text or Text to Sign!
          </Text>
        )}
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
      paddingHorizontal: 19,
      paddingTop: 42,
    },

    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 19,
    },

    greeting: {
      fontSize: 14,
      color: colors.forest,
    },

    name: {
      fontSize: 25,
      fontWeight: '800',
      color: colors.forest,
      marginTop: 2,
    },

    dayBadge: {
      backgroundColor: colors.marigold,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
    },

    dayText: {
      color: '#173F3B',
      fontSize: 11,
      fontWeight: '700',
    },

    signCard: {
      backgroundColor: isDark ? colors.softSage : colors.deepTeal,
      borderRadius: 15,
      padding: 16,
      minHeight: 225,
      alignItems: 'center',
      marginBottom: 12,
    },

    cardLabel: {
      alignSelf: 'flex-start',
      color: isDark ? colors.forest : '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },

    videoFrame: {
      width: '100%',
      marginTop: 8,
      padding: 7,
      borderRadius: 22,
      borderWidth: 1.5,
      borderColor: isDark ? '#60768A' : '#243B59',
      backgroundColor: '#FFF9F0',
    },

    videoContainer: {
      height: 145,
      width: '100%',
      borderRadius: 18,
      overflow: 'hidden',
      backgroundColor: colors.softSage,
    },

    signVideo: {
      width: '100%',
      height: '100%',
      borderRadius: 18,
      overflow: 'hidden',
    },

    signTitle: {
      color: isDark ? colors.forest : '#FFFFFF',
      fontSize: 17,
      fontWeight: '800',
      marginTop: 8,
    },

    videoUnavailable: {
      minHeight: 145,
      justifyContent: 'center',
      alignItems: 'center',
    },

    videoUnavailableText: {
      color: isDark ? colors.forest : '#FFFFFF',
      fontSize: 12,
    },

    shortcutsRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 12,
    },

    shortcutCard: {
      flex: 1,
      borderRadius: 13,
      paddingVertical: 13,
      paddingHorizontal: 10,
      minHeight: 105,
      justifyContent: 'space-between',
    },

    shortcutTitle: {
      fontSize: 13,
      fontWeight: '800',
    },

    conversionVisual: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      marginVertical: 9,
    },

    shortcutSubtitle: {
      fontSize: 10,
    },

    recentCard: {
      backgroundColor: colors.softSage,
      borderRadius: 14,
      padding: 13,
    },

    recentHeading: {
      color: colors.forest,
      fontSize: 15,
      fontWeight: '800',
      marginBottom: 10,
    },

    recentList: {
      gap: 12,
    },

    historyCard: {
      minHeight: 76,
      backgroundColor: colors.white,
      borderRadius: 13,
      paddingHorizontal: 12,
      paddingVertical: 12,
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#E8E9E1',
    },

    historyIcon: {
      width: 42,
      height: 42,
      borderRadius: 12,
      backgroundColor: colors.softSage,
      justifyContent: 'center',
      alignItems: 'center',
    },

    historyDetails: {
      flex: 1,
      marginLeft: 11,
    },

    historyTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.forest,
    },

    historyDate: {
      fontSize: 10,
      color: isDark ? '#B0BDB7' : '#858D84',
      marginTop: 5,
    },

    savedLabel: {
      backgroundColor: colors.softSage,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 15,
    },

    savedText: {
      fontSize: 9,
      fontWeight: '700',
      color: colors.deepTeal,
    },

    recentEmptyState: {
      paddingVertical: 18,
      alignItems: 'center',
    },

    recentStateText: {
      fontSize: 12,
      color: colors.forest,
      opacity: 0.72,
      lineHeight: 18,
      paddingVertical: 6,
    },
  });
