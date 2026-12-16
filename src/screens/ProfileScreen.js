
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
} from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { getFavorites, getHistory } from '../services/api';
import {
  getCachedHistoryTotal,
  getCachedFavoritesTotal,
  refreshHistoryFromServer,
  refreshFavoritesFromServer,
  syncPendingOperations,
} from '../services/offlineData';
import { computeDaysActive } from '../utils/formatters';

const PROFILE_OPTIONS = [
  {
    title: 'Edit profile',
    subtitle: 'Edit your profile',
    icon: 'person-outline',
  },
  {
    title: 'Favorites',
    subtitle: 'Your saved signs',
    icon: 'heart-outline',
  },
  {
    title: 'Settings',
    subtitle: 'Appearance and other',
    icon: 'settings-outline',
  },
];

function ProfileOption({ item, onPress, colors }) {
  return (
    <Pressable
      style={[
        styles.optionCard,
        { backgroundColor: colors.white },
      ]}
      onPress={onPress}
    >
      <View
        style={[
          styles.optionIconContainer,
          { backgroundColor: colors.softSage },
        ]}
      >
        <Ionicons
          name={item.icon}
          size={22}
          color={colors.deepTeal}
        />
      </View>

      <View style={styles.optionTextContainer}>
        <Text style={[styles.optionTitle, { color: colors.forest }]}>
          {item.title}
        </Text>

        <Text style={[styles.optionSubtitle, { color: colors.deepTeal }]}>
          {item.subtitle}
        </Text>
      </View>

      <Ionicons
        name="chevron-forward"
        size={19}
        color={colors.mutedSage}
      />
    </Pressable>
  );
}

export default function ProfileScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const { colors } = useAppTheme();
  const { user, refreshProfile } = useAuth();
  const [stats, setStats] = useState({
    translations: null,
    favorites: null,
  });
  const [loadingStats, setLoadingStats] = useState(false);
  const hasLoadedStatsRef = React.useRef(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      async function loadProfileSummary() {
        // Silent refresh on return navigation prevents stat placeholder/layout flicker.
        const showLoading = !hasLoadedStatsRef.current;
        if (showLoading) setLoadingStats(true);
        const userId = user?.id == null ? null : String(user.id);
        try {
          // Offline-first: show cached totals immediately when available.
          if (userId) {
            const [cachedHistoryTotal, cachedFavoritesTotal] = await Promise.all([
              getCachedHistoryTotal({ userId }),
              getCachedFavoritesTotal({ userId }),
            ]);
            if (active) {
              setStats((prev) => ({
                translations:
                  typeof cachedHistoryTotal === 'number' ? cachedHistoryTotal : prev.translations,
                favorites:
                  typeof cachedFavoritesTotal === 'number' ? cachedFavoritesTotal : prev.favorites,
              }));
              hasLoadedStatsRef.current = true;
            }
          }

          // Best-effort background sync/refresh from server (preserves existing behavior).
          if (userId) {
            syncPendingOperations(userId).catch(() => {});
            try {
              const [historyRes, favoritesRes] = await Promise.all([
                refreshHistoryFromServer({ userId, limit: 50, offset: 0, eventType: null }),
                refreshFavoritesFromServer({ userId, limit: 100, offset: 0 }),
              ]);
              refreshProfile().catch(() => {});
              if (active) {
                setStats({
                  translations: historyRes?.total ?? historyRes?.items?.length ?? 0,
                  favorites: favoritesRes?.total ?? favoritesRes?.items?.length ?? 0,
                });
                hasLoadedStatsRef.current = true;
              }
            } catch {
              // Fallback to direct count endpoints when refresh path fails.
              try {
                const [historyRes, favoritesRes] = await Promise.all([
                  getHistory({ limit: 1, offset: 0 }),
                  getFavorites({ limit: 1, offset: 0 }),
                ]);
                refreshProfile().catch(() => {});
                if (active) {
                  setStats({
                    translations: historyRes?.total ?? 0,
                    favorites: favoritesRes?.total ?? 0,
                  });
                  hasLoadedStatsRef.current = true;
                }
              } catch {
                // Keep existing/cached counts if network fails temporarily.
              }
            }
          } else {
            const [historyRes, favoritesRes] = await Promise.all([
              getHistory({ limit: 1, offset: 0 }),
              getFavorites({ limit: 1, offset: 0 }),
            ]);
            refreshProfile().catch(() => {});
            if (active) {
              setStats({
                translations: historyRes?.total ?? 0,
                favorites: favoritesRes?.total ?? 0,
              });
              hasLoadedStatsRef.current = true;
            }
          }
        } catch {
          // Keep existing counts if network fails temporarily
        } finally {
          if (active && showLoading) {
            setLoadingStats(false);
          }
        }
      }

      loadProfileSummary();
      return () => {
        active = false;
      };
    }, [refreshProfile, user])
  );
  const handleOptionPress = (title) => {
    if (title === 'Edit profile') {
      navigation.navigate('EditProfile');
      return;
    }

    if (title === 'Favorites') {
      const tabNavigation = navigation.getParent();

      tabNavigation?.navigate('History', {
        screen: 'Favorites',
      });

      return;
    }

    if (title === 'Settings') {
      navigation.navigate('Settings');
      return;
    }
  };

  const displayName = user?.display_name || user?.full_name || 'User';
  const email = user?.email || '';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U';
  const daysActive = computeDaysActive(user?.created_at);

  const dynamicStyles = createStyles(colors);

  return (
    <View style={dynamicStyles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom: getTabBarContentPadding(insets.bottom),
          },
        ]}
      >
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 12,
              backgroundColor: '#236B65',
            },
          ]}
        >
          <Pressable
            style={styles.backButton}
            onPress={() => navigation.getParent()?.navigate('Home')}
          >
            <Ionicons
              name="arrow-back"
              size={25}
              color={colors.ivory}
            />
          </Pressable>

          <Text style={[styles.headerTitle, { color: colors.ivory }]}>
            Profile
          </Text>

          <View style={styles.avatarPosition}>
            <View
              style={[
                styles.avatar,
                {
                  backgroundColor: colors.marigold,
                  borderColor: colors.ivory,
                },
              ]}
            >
              <Text style={[styles.avatarInitial, { color: colors.forest }]}>
                {initial}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.userInfo}>
          <Text style={[styles.userName, { color: colors.forest }]}>
            {displayName}
          </Text>

          <Text style={[styles.userEmail, { color: colors.deepTeal }]}>
            {email}
          </Text>
        </View>

        <View
          style={[
            styles.statsCard,
            { backgroundColor: colors.white },
          ]}
        >
          <View style={styles.statItem}>
            {loadingStats && stats.translations === null ? (
              <ActivityIndicator size="small" color={colors.deepTeal} />
            ) : (
              <Text style={[styles.statNumber, { color: colors.forest }]}>
                {stats.translations ?? 0}
              </Text>
            )}
            <Text style={[styles.statLabel, { color: colors.deepTeal }]}>
              History
            </Text>
          </View>

          <View
            style={[
              styles.statDivider,
              { backgroundColor: colors.softSage },
            ]}
          />

          <View style={styles.statItem}>
            {loadingStats && stats.favorites === null ? (
              <ActivityIndicator size="small" color={colors.deepTeal} />
            ) : (
              <Text style={[styles.statNumber, { color: colors.forest }]}>
                {stats.favorites ?? 0}
              </Text>
            )}
            <Text style={[styles.statLabel, { color: colors.deepTeal }]}>
              Favorites
            </Text>
          </View>

          <View
            style={[
              styles.statDivider,
              { backgroundColor: colors.softSage },
            ]}
          />

          <View style={styles.statItem}>
            <Text style={[styles.statNumber, { color: colors.forest }]}>
              {daysActive}
            </Text>
            <Text style={[styles.statLabel, { color: colors.deepTeal }]}>
              Days active
            </Text>
          </View>
        </View>

        <View style={styles.optionsContainer}>
          {PROFILE_OPTIONS.map((item) => (
            <ProfileOption
              key={item.title}
              item={item}
              colors={colors}
              onPress={() => handleOptionPress(item.title)}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },

  header: {
    height: 190,
    borderBottomLeftRadius: 38,
    borderBottomRightRadius: 38,
    paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    position: 'relative',
  },

  backButton: {
    width: 42,
    height: 42,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },

  headerTitle: {
    fontSize: 23,
    fontWeight: '700',
    marginTop: 8,
  },

  avatarPosition: {
    position: 'absolute',
    bottom: -48,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatar: {
    width: 106,
    height: 106,
    borderRadius: 53,
    borderWidth: 5,
    justifyContent: 'center',
    alignItems: 'center',
  },

  avatarInitial: {
    width: '100%',
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
    fontSize: 51,
    lineHeight: 60,
    fontWeight: '800',
  },

  userInfo: {
    alignItems: 'center',
    marginTop: 58,
    marginBottom: 22,
  },

  userName: {
    fontSize: 22,
    fontWeight: '700',
  },

  userEmail: {
    fontSize: 13,
    marginTop: 4,
  },

  statsCard: {
    height: 76,
    marginHorizontal: SCREEN_HORIZONTAL_MARGIN,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    marginBottom: 25,
  },

  statItem: {
    flex: 1,
    alignItems: 'center',
  },

  statNumber: {
    fontSize: 19,
    fontWeight: '700',
  },

  statLabel: {
    fontSize: 11,
    marginTop: 3,
  },

  statDivider: {
    width: 1,
    height: 34,
  },

  optionsContainer: {
    paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    gap: 9,
  },

  optionCard: {
    minHeight: 63,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
  },

  optionIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },

  optionTextContainer: {
    flex: 1,
  },

  optionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },

  optionSubtitle: {
    fontSize: 11,
    marginTop: 3,
  },
});

const createStyles = (colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.ivory,
    },
  });
