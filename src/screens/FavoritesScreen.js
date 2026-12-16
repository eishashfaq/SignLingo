
import React, { useCallback, useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

import { useAppTheme } from '../context/ThemeContext';

import {
  loadFavoritesOfflineFirst,
  refreshFavoritesFromServer,
  deleteFavoriteOfflineFirst,
  syncPendingOperations,
} from '../services/offlineData';
import { useAuth } from '../context/AuthContext';

import { formatTimestamp } from '../utils/formatters';

export default function FavoritesScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  const [favorites, setFavorites] = useState([]);
  const [searchText, setSearchText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [removingIds, setRemovingIds] = useState([]);
  const [errorMessage, setErrorMessage] = useState('');
  const favoritesRef = React.useRef([]);
  React.useEffect(() => { favoritesRef.current = favorites; }, [favorites]);

  const loadFavorites = useCallback(async ({ refresh = false } = {}) => {
    const userId = user?.id == null ? null : String(user.id);
    if (!userId) {
      setFavorites([]);
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }

    const hasExisting = favoritesRef.current.length > 0;
    if (refresh) {
      setIsRefreshing(true);
    } else if (!hasExisting) {
      setIsLoading(true);
    }

    setErrorMessage('');

    try {
      const local = await loadFavoritesOfflineFirst({ userId, limit: 100, offset: 0 });
      const localItems = local.items || [];
      setFavorites(localItems);
      if (localItems.length > 0) setIsLoading(false);

      try {
        const refreshed = await refreshFavoritesFromServer({ userId, limit: 100, offset: 0 });
        setFavorites(refreshed.items || []);
        setErrorMessage('');
      } catch (error) {
        if (localItems.length === 0) {
          setErrorMessage(error?.message || 'Unable to load your saved favorites.');
        }
      }
    } catch (error) {
      if (favoritesRef.current.length === 0) {
        setErrorMessage(error?.message || 'Unable to load your saved favorites.');
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      loadFavorites();
      if (user?.id != null) {
        syncPendingOperations(String(user.id)).catch(() => {});
      }
    }, [loadFavorites, user])
  );

  const removeFavorite = async (id) => {
    const userId = user?.id == null ? null : String(user.id);
    if (!userId) return;
    if (removingIds.includes(id)) return;

    setRemovingIds((prev) => [...prev, id]);

    try {
      await deleteFavoriteOfflineFirst({ userId, favoriteId: id });
      setFavorites((prev) =>
        prev.filter((item) => String(item.id) !== String(id))
      );
    } catch (error) {
      Alert.alert(
        'Could Not Remove Favorite',
        error?.message || 'Unable to remove this favorite right now.'
      );
    } finally {
      setRemovingIds((prev) =>
        prev.filter((itemId) => String(itemId) !== String(id))
      );
    }
  };

  const filteredFavorites = favorites.filter((item) =>
    item.sign_label
      .toLowerCase()
      .includes(searchText.trim().toLowerCase())
  );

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
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => loadFavorites({ refresh: true })}
          tintColor={colors.deepTeal}
        />
      }
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Back to History"
        >
          <Ionicons
            name="arrow-back"
            size={22}
            color={colors.forest}
          />
        </Pressable>

        <Text style={styles.headerTitle}>Favorites</Text>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <Ionicons
          name="search-outline"
          size={19}
          color={colors.deepTeal}
        />

        <TextInput
          style={styles.searchInput}
          placeholder="Search saved signs"
          placeholderTextColor={isDark ? '#AAB8B1' : '#929A91'}
          value={searchText}
          onChangeText={setSearchText}
        />

        {searchText.length > 0 && (
          <Pressable onPress={() => setSearchText('')}>
            <Ionicons
              name="close-circle"
              size={19}
              color={colors.deepTeal}
            />
          </Pressable>
        )}
      </View>

      {/* Favorites List */}
      <View style={styles.favoritesList}>
        {isLoading && favorites.length === 0 ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator
              size="large"
              color={colors.deepTeal}
            />

            <Text style={styles.emptySubtitle}>
              Loading favorites...
            </Text>
          </View>
        ) : errorMessage ? (
          <View style={styles.stateContainer}>
            <Ionicons
              name="alert-circle-outline"
              size={36}
              color={colors.terracotta}
            />

            <Text style={styles.emptyTitle}>
              Unable to load favorites
            </Text>

            <Text style={styles.emptySubtitle}>
              {errorMessage}
            </Text>

            <Pressable
              style={styles.retryButton}
              onPress={() => loadFavorites()}
            >
              <Text style={styles.retryButtonText}>
                Retry
              </Text>
            </Pressable>
          </View>
        ) : filteredFavorites.length > 0 ? (
          filteredFavorites.map((item) => {
            const isRemoving = removingIds.includes(item.id);

            return (
              <View
                key={item.id}
                style={styles.favoriteCard}
              >
                <View style={styles.favoriteIcon}>
                  <Ionicons
                    name="hand-left-outline"
                    size={22}
                    color={colors.deepTeal}
                  />
                </View>

                <View style={styles.favoriteDetails}>
                  <Text style={styles.favoriteTitle}>
                    {item.sign_label}
                  </Text>

                  <Text style={styles.favoriteCategory}>
                    {formatTimestamp(item.created_at)}
                  </Text>
                </View>

                <Pressable
                  style={styles.heartButton}
                  onPress={() => removeFavorite(item.id)}
                  disabled={isRemoving}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.sign_label} from favorites`}
                >
                  {isRemoving ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.marigold}
                    />
                  ) : (
                    <Ionicons
                      name="heart"
                      size={21}
                      color={colors.marigold}
                    />
                  )}
                </Pressable>
              </View>
            );
          })
        ) : (
          <View style={styles.emptyContainer}>
            <Ionicons
              name="heart-outline"
              size={38}
              color={colors.marigold}
            />

            <Text style={styles.emptyTitle}>
              {searchText.trim()
                ? 'No matching favorites'
                : 'No favorites yet'}
            </Text>

            <Text style={styles.emptySubtitle}>
              {searchText.trim()
                ? 'Try a different search term.'
                : 'Star a sign demonstration to save it here.'}
            </Text>
          </View>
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
      paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    },

    header: {
      marginBottom: 20,
    },

    backButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
      marginBottom: 5,
    },

    headerTitle: {
      fontSize: 25,
      fontWeight: '800',
      color: colors.forest,
    },

    searchContainer: {
      height: 46,
      backgroundColor: colors.white,
      borderWidth: 1,
      borderColor: isDark ? '#465A53' : '#D9DED5',
      borderRadius: 13,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      marginBottom: 18,
    },

    searchInput: {
      flex: 1,
      fontSize: 13,
      color: colors.forest,
      marginLeft: 10,
      paddingVertical: 8,
    },

    favoritesList: {
      gap: 12,
    },

    favoriteCard: {
      minHeight: 76,
      backgroundColor: colors.white,
      borderRadius: 13,
      paddingHorizontal: 13,
      paddingVertical: 12,
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#E8E9E1',
    },

    favoriteIcon: {
      width: 43,
      height: 43,
      borderRadius: 12,
      backgroundColor: colors.softSage,
      justifyContent: 'center',
      alignItems: 'center',
    },

    favoriteDetails: {
      flex: 1,
      marginLeft: 12,
    },

    favoriteTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.forest,
    },

    favoriteCategory: {
      fontSize: 10,
      color: isDark ? '#B0BDB7' : '#858D84',
      marginTop: 5,
    },

    heartButton: {
      width: 38,
      height: 38,
      justifyContent: 'center',
      alignItems: 'center',
    },

    stateContainer: {
      alignItems: 'center',
      paddingVertical: 40,
      gap: 10,
    },

    emptyContainer: {
      alignItems: 'center',
      paddingVertical: 45,
    },

    emptyTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.forest,
      marginTop: 12,
    },

    emptySubtitle: {
      fontSize: 11,
      color: colors.deepTeal,
      marginTop: 6,
      textAlign: 'center',
    },

    retryButton: {
      marginTop: 10,
      paddingHorizontal: 20,
      paddingVertical: 9,
      borderRadius: 20,
      backgroundColor: '#236B65',
    },

    retryButtonText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
  });

