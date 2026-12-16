import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';

import {
  checkBackendHealth,
  getRecognitionStatus,
  getTranslationStatus,
} from '../services/api';
import {
  loadHistoryOfflineFirst,
  refreshHistoryFromServer,
  syncPendingOperations,
} from '../services/offlineData';
import {
  ensureSignOfDayCached,
  resolveSignOfDaySource,
} from '../services/signOfDayCache';
import { SIGN_VIDEOS } from '../data/signVideos';
import { COLORS } from '../constants/layout';
import {
  formatEventTypeIcon,
  formatEventTypeLabel,
  formatTimestamp,
} from '../utils/formatters';

// Account-scoped in-memory cache. Never reuse across users.
let recentHistoryCache = { userId: null, items: [] };

function getCachedItemsForAccount(userId) {
  if (!userId) return null;
  if (
    recentHistoryCache.userId === userId &&
    Array.isArray(recentHistoryCache.items)
  ) {
    return recentHistoryCache.items;
  }
  return null;
}

function setCachedItemsForAccount(userId, items) {
  if (!userId) {
    recentHistoryCache = { userId: null, items: [] };
    return;
  }
  recentHistoryCache = { userId: String(userId), items: Array.isArray(items) ? items : [] };
}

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

  // Stable per-account key. If unavailable, do not use cache.
  const accountId = user?.id != null ? String(user.id) : null;
  const currentAccountIdRef = useRef(accountId);
  useEffect(() => {
    currentAccountIdRef.current = accountId;
  }, [accountId]);

  const initialCachedItems = getCachedItemsForAccount(accountId);
  // State is tagged with the account it belongs to so we never render another
  // account's records, even for a brief render before effects run.
  const [recentState, setRecentState] = useState(() => ({
    accountId,
    items: initialCachedItems || [],
    error: '',
    loading: !Array.isArray(initialCachedItems),
  }));
  const [dailyDateKey, setDailyDateKey] = useState(getLocalDateKey);
  const [dailySignState, setDailySignState] = useState({
    word: null,
    videoUri: null,
    source: 'init',
  });
  const dailySignRequestRef = useRef(0);
  const isScreenFocused = useIsFocused();
  const isScreenFocusedRef = useRef(isScreenFocused);
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    isScreenFocusedRef.current = isScreenFocused;
  }, [isScreenFocused]);

  // Render-time guard: if auth account changed, do not show stale state.
  const hasCurrentAccountCache = Array.isArray(getCachedItemsForAccount(accountId));
  const recentItems =
    recentState.accountId === accountId
      ? recentState.items
      : (hasCurrentAccountCache ? getCachedItemsForAccount(accountId) : []);
  const recentError =
    recentState.accountId === accountId ? recentState.error : '';
  const loadingRecent =
    recentState.accountId === accountId
      ? recentState.loading
      : accountId
        ? !hasCurrentAccountCache
        : false;

  const styles = createStyles(colors, isDark);

  const intendedDailySign = getDailySign(dailyDateKey);
  // Prefer resolved/cached local sign; fall back to intended remote selection; keep last cached on offline date change.
  const dailySign =
    dailySignState?.videoUri && dailySignState?.word
      ? { word: dailySignState.word, videoUrl: dailySignState.videoUri }
      : intendedDailySign?.videoUrl
        ? intendedDailySign
        : null;

  const dailyPlayer = useVideoPlayer(
    dailySign?.videoUrl || null,
    (player) => {
      player.loop = true;
      player.muted = true;
      player.play();
    }
  );

  useEffect(() => {
    let active = true;
    const requestId = ++dailySignRequestRef.current;
    const intended = getDailySign(dailyDateKey);

    async function resolveAndCacheDailySign() {
      // 1) Resolve local cache / safe fallback first for offline availability.
      try {
        const resolved = await resolveSignOfDaySource({
          dateKey: dailyDateKey,
          word: intended?.word || '',
          remoteUrl: intended?.videoUrl || '',
        });

        if (!active || requestId !== dailySignRequestRef.current) return;

        if (resolved?.videoUri && resolved?.word) {
          setDailySignState({
            word: resolved.word,
            videoUri: resolved.videoUri,
            source: resolved.source || 'resolved',
          });
        } else {
          // No remote and no valid cache: keep previous valid cached sign if present.
          setDailySignState((prev) =>
            prev?.videoUri && prev?.word
              ? prev
              : { word: null, videoUri: null, source: 'unavailable' }
          );
        }
      } catch {
        if (!active || requestId !== dailySignRequestRef.current) return;
        // On resolution error, preserve previous valid cached sign.
        setDailySignState((prev) =>
          prev?.videoUri && prev?.word
            ? prev
            : { word: null, videoUri: null, source: 'unavailable' }
        );
      }

      // 2) Background download/cache for intended selection (only when remote URL exists).
      if (intended?.videoUrl && intended?.word) {
        try {
          const ensured = await ensureSignOfDayCached({
            dateKey: dailyDateKey,
            word: intended.word,
            remoteUrl: intended.videoUrl,
          });

          if (!active || requestId !== dailySignRequestRef.current) return;

          const cached = ensured?.cache;
          // Guard against stale async completion: only adopt result for the current intended remote URL.
          if (cached?.localUri && cached?.remoteUrl === intended.videoUrl) {
            const nextUri = cached.localUri;
            const nextWord = intended.word || cached.word;
            setDailySignState((prev) => {
              if (
                prev?.videoUri === nextUri &&
                prev?.word === nextWord &&
                prev?.source === 'local-cache'
              ) {
                return prev;
              }
              return {
                word: nextWord,
                videoUri: nextUri,
                source: 'local-cache',
              };
            });
          }
          // On failure, keep existing resolved/cached state.
        } catch {
          // Background caching failure is non-blocking; keep previous/cached playback.
        }
      }
    }

    resolveAndCacheDailySign();
    return () => {
      active = false;
    };
  }, [dailyDateKey]);

  useFocusEffect(
    useCallback(() => {
      if (!dailySign?.videoUrl) {
        return undefined;
      }

      try {
        dailyPlayer.play();
      } catch {
        // Player may be unavailable during navigation transitions.
      }

      return () => {
        try {
          dailyPlayer.pause();
        } catch {
          // Player may already be released during teardown.
        }
      };
    }, [dailyPlayer, dailySign?.videoUrl])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState === 'background' || nextState === 'inactive') {
        try {
          dailyPlayer.pause();
        } catch {
          // Player may be unavailable during lifecycle transitions.
        }
        return;
      }

      if (nextState === 'active') {
        // Preserve existing app-active date refresh.
        setDailyDateKey(getLocalDateKey());

        const wasBackgroundOrInactive = prevState === 'background' || prevState === 'inactive';
        if (wasBackgroundOrInactive && isScreenFocusedRef.current && dailySign?.videoUrl) {
          try {
            dailyPlayer.play();
          } catch {
            // Player may be unavailable during lifecycle transitions.
          }
        }
      }
    });

    return () => subscription.remove();
  }, [dailyPlayer, dailySign?.videoUrl]);

  useEffect(() => {
    async function checkStatus() {
      try {
        // Fire-and-forget: status checks are informational and should not block UI.
        checkBackendHealth().catch(() => {});
        getRecognitionStatus().catch(() => {});
        getTranslationStatus().catch(() => {});
      } catch {
        // Backend status check is non-blocking
      }
    }

    checkStatus();
  }, []);



  useFocusEffect(
    useCallback(() => {
      let active = true;
      const requestAccountId = accountId;

      setDailyDateKey(getLocalDateKey());

      async function loadRecentHistory() {
        // No stable account id: do not use cache or stale data.
        if (!requestAccountId) {
          setCachedItemsForAccount(null, []);
          if (active && currentAccountIdRef.current === requestAccountId) {
            setRecentState({
              accountId: requestAccountId,
              items: [],
              error: '',
              loading: false,
            });
          }
          return;
        }

        // Non-blocking diagnostics/sync.
        checkBackendHealth().catch(() => {});
        getTranslationStatus().catch(() => {});
        getRecognitionStatus().catch(() => {});
        syncPendingOperations(requestAccountId).catch(() => {});

        const cachedItems = getCachedItemsForAccount(requestAccountId);
        const hasSameAccountCache = Array.isArray(cachedItems);

        if (!hasSameAccountCache) {
          // Never show another account's records while loading this account.
          setCachedItemsForAccount(null, []);
          if (active && currentAccountIdRef.current === requestAccountId) {
            setRecentState({
              accountId: requestAccountId,
              items: [],
              error: '',
              loading: true,
            });
          }
        } else {
          // Warm cache for same account: render immediately, refresh in background.
          if (active && currentAccountIdRef.current === requestAccountId) {
            setRecentState({
              accountId: requestAccountId,
              items: cachedItems,
              error: '',
              loading: false,
            });
          }
        }

        try {
          // 1) Local persistent cache first (shared with History screen).
          const local = await loadHistoryOfflineFirst({
            userId: requestAccountId,
            eventType: null,
            limit: 2,
            offset: 0,
          });
          const localItems = Array.isArray(local?.items) ? local.items : [];
          if (active && currentAccountIdRef.current === requestAccountId) {
            setCachedItemsForAccount(requestAccountId, localItems);
            setRecentState({
              accountId: requestAccountId,
              items: localItems,
              error: '',
              loading: false,
            });
          }

          // 2) Background server refresh.
          try {
            const refreshed = await refreshHistoryFromServer({
              userId: requestAccountId,
              eventType: null,
              limit: 2,
              offset: 0,
            });
            const items = Array.isArray(refreshed?.items) ? refreshed.items : [];
            if (!active || currentAccountIdRef.current !== requestAccountId) return;
            setCachedItemsForAccount(requestAccountId, items);
            setRecentState({
              accountId: requestAccountId,
              items,
              error: '',
              loading: false,
            });
          } catch (error) {
            if (!active || currentAccountIdRef.current !== requestAccountId) return;
            const sameAccountCachedItems = getCachedItemsForAccount(requestAccountId);
            if (Array.isArray(sameAccountCachedItems) && sameAccountCachedItems.length > 0) {
              setRecentState({
                accountId: requestAccountId,
                items: sameAccountCachedItems,
                error: '',
                loading: false,
              });
            } else if (localItems.length > 0) {
              setRecentState({
                accountId: requestAccountId,
                items: localItems,
                error: '',
                loading: false,
              });
            } else {
              setRecentState({
                accountId: requestAccountId,
                items: [],
                error: error?.message || 'Failed to load recent history.',
                loading: false,
              });
            }
          }
        } catch (error) {
          if (!active || currentAccountIdRef.current !== requestAccountId) {
            return;
          }

          // A failed request for current account must not expose another account's data.
          // Keep same-account cached data if it exists; otherwise show error state.
          const sameAccountCachedItems = getCachedItemsForAccount(requestAccountId);
          if (Array.isArray(sameAccountCachedItems)) {
            setRecentState({
              accountId: requestAccountId,
              items: sameAccountCachedItems,
              error: '',
              loading: false,
            });
          } else {
            setCachedItemsForAccount(null, []);
            setRecentState({
              accountId: requestAccountId,
              items: [],
              error: error?.message || 'Failed to load recent history.',
              loading: false,
            });
          }
        }
      }

      loadRecentHistory();
      return () => {
        active = false;
      };
    }, [accountId])
  );

  const displayName = user?.display_name || user?.full_name || 'Learner';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: tabBarHeight + 24 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.greeting}>Assalam o Alaikum,</Text>
        <Text style={styles.name}>{displayName}</Text>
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
              translateRequest: { mode: 'textToSign', timestamp: Date.now() },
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

    signCard: {
      backgroundColor: isDark ? colors.softSage : colors.deepTeal,
      borderRadius: 15,
      padding: 16,
      minHeight: 225,
      alignItems: 'center',
      marginBottom: 12,
      borderWidth: 2,
      // Dark Mode: match bottom nav bar color (COLORS.forest / #173F3B). Light Mode unchanged.
      borderColor: isDark ? COLORS.forest : '#E6D8A8',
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
      // Light Mode matches Dashboard Recent cards (colors.white = #FFFFFF); Dark Mode preserved as navbar forest.
      backgroundColor: isDark ? COLORS.forest : colors.white,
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
      paddingVertical: 10,
      paddingHorizontal: 13,
    },

    recentHeading: {
      color: colors.forest,
      fontSize: 15,
      fontWeight: '800',
      marginBottom: 8,
    },

    recentList: {
      gap: 9,
    },

    historyCard: {
      minHeight: 70,
      backgroundColor: colors.white,
      borderRadius: 13,
      paddingHorizontal: 12,
      paddingVertical: 9,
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
      paddingVertical: 12,
      alignItems: 'center',
    },

    recentStateText: {
      fontSize: 12,
      color: colors.forest,
      opacity: 0.72,
      lineHeight: 18,
      paddingVertical: 2,
    },
  });