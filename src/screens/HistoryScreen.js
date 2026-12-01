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
  clearHistory,
  deleteHistoryItem,
  getHistory,
} from '../services/api';
import {
  formatEventTypeIcon,
  formatEventTypeLabel,
  formatTimestamp,
} from '../utils/formatters';

const FILTER_OPTIONS = [
  { label: 'All', value: null },
  { label: 'Sign to Text', value: 'isolated_asl_recognition' },
  { label: 'Text to Sign', value: 'text_to_sign' },
];

export default function HistoryScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [searchText, setSearchText] = useState('');
  const [eventTypeFilter, setEventTypeFilter] = useState(null);
  const [historyItems, setHistoryItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [deletingIds, setDeletingIds] = useState([]);
  const [isClearing, setIsClearing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  const loadHistory = useCallback(
    async ({ refresh = false } = {}) => {
      if (refresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage('');

      try {
        const response = await getHistory({
          limit: 50,
          offset: 0,
          eventType: eventTypeFilter,
        });
        setHistoryItems(response?.items || []);
      } catch (error) {
        setErrorMessage(
          error?.message || 'Unable to load your translation history.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [eventTypeFilter]
  );

  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [loadHistory])
  );

  const handleDeleteItem = async (id) => {
    if (deletingIds.includes(id)) return;

    setDeletingIds((prev) => [...prev, id]);
    try {
      await deleteHistoryItem(id);
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
    } catch (error) {
      Alert.alert(
        'Delete Failed',
        error?.message || 'Unable to delete this history entry.'
      );
    } finally {
      setDeletingIds((prev) => prev.filter((itemId) => itemId !== id));
    }
  };

  const handleClearHistory = () => {
    if (historyItems.length === 0 || isClearing) return;

    Alert.alert(
      'Clear History',
      'Delete all saved translation history entries?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            setIsClearing(true);
            try {
              await clearHistory();
              setHistoryItems([]);
            } catch (error) {
              Alert.alert(
                'Clear Failed',
                error?.message || 'Unable to clear history right now.'
              );
            } finally {
              setIsClearing(false);
            }
          },
        },
      ]
    );
  };

  const filteredHistory = historyItems.filter((item) =>
    item.result_label.toLowerCase().includes(searchText.trim().toLowerCase())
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
          onRefresh={() => loadHistory({ refresh: true })}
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
          onPress={() => navigation.navigate('Home')}
          accessibilityRole="button"
          accessibilityLabel="Back to Home"
        >
          <Ionicons
            name="arrow-back"
            size={22}
            color={colors.forest}
          />
        </Pressable>

        <View style={styles.headerRow}>
          <Text style={styles.headerTitle}>History</Text>

          {historyItems.length > 0 && (
            <Pressable
              style={styles.clearButton}
              onPress={handleClearHistory}
              disabled={isClearing}
            >
              {isClearing ? (
                <ActivityIndicator size="small" color={colors.terracotta} />
              ) : (
                <Text style={styles.clearButtonText}>Clear All</Text>
              )}
            </Pressable>
          )}
        </View>
      </View>

      {/* Event Type Filter Chips */}
      <View style={styles.filterRow}>
        {FILTER_OPTIONS.map((option) => {
          const isSelected = eventTypeFilter === option.value;
          return (
            <Pressable
              key={option.label}
              style={[
                styles.filterChip,
                isSelected && styles.filterChipActive,
              ]}
              onPress={() => setEventTypeFilter(option.value)}
            >
              <Text
                style={[
                  styles.filterChipText,
                  isSelected && styles.filterChipTextActive,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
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
          placeholder="Search translations"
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

      {/* History List */}
      <View style={styles.historyList}>
        {isLoading && historyItems.length === 0 ? (
          <View style={styles.emptyContainer}>
            <ActivityIndicator size="large" color={colors.deepTeal} />
            <Text style={styles.emptySubtitle}>Loading history...</Text>
          </View>
        ) : errorMessage ? (
          <View style={styles.emptyContainer}>
            <Ionicons
              name="alert-circle-outline"
              size={36}
              color={colors.terracotta}
            />
            <Text style={styles.emptyTitle}>Unable to load history</Text>
            <Text style={styles.emptySubtitle}>{errorMessage}</Text>
            <Pressable
              style={styles.retryButton}
              onPress={() => loadHistory()}
            >
              <Text style={styles.retryButtonText}>Retry</Text>
            </Pressable>
          </View>
        ) : filteredHistory.length > 0 ? (
          filteredHistory.map((item) => {
            const isDeleting = deletingIds.includes(item.id);
            return (
              <View key={item.id} style={styles.historyCard}>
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

                <View style={styles.cardActions}>
                  <View style={styles.savedLabel}>
                    <Text style={styles.savedText}>
                      {formatEventTypeLabel(item.event_type)}
                    </Text>
                  </View>

                  <Pressable
                    style={styles.deleteButton}
                    onPress={() => handleDeleteItem(item.id)}
                    disabled={isDeleting}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${item.result_label} from history`}
                  >
                    {isDeleting ? (
                      <ActivityIndicator size="small" color={colors.terracotta} />
                    ) : (
                      <Ionicons
                        name="trash-outline"
                        size={17}
                        color={colors.terracotta}
                      />
                    )}
                  </Pressable>
                </View>
              </View>
            );
          })
        ) : (
          <View style={styles.emptyContainer}>
            <Ionicons
              name="time-outline"
              size={35}
              color={colors.mutedSage}
            />

            <Text style={styles.emptyTitle}>
              {searchText.trim()
                ? 'No translations found'
                : 'No history yet'}
            </Text>

            <Text style={styles.emptySubtitle}>
              {searchText.trim()
                ? 'Try searching with another word or phrase.'
                : 'Completed Sign to Text and Text to Sign translations will appear here.'}
            </Text>
          </View>
        )}
      </View>

      {/* View Favorites Button */}
      <Pressable
        style={styles.favoritesButton}
        onPress={() => navigation.navigate('Favorites')}
        accessibilityRole="button"
      >
        <Text style={styles.favoritesButtonText}>
          View Favorites
        </Text>
      </Pressable>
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
      marginBottom: 16,
    },

    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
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

    clearButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.terracotta,
    },

    clearButtonText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.terracotta,
    },

    filterRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 14,
      flexWrap: 'wrap',
    },

    filterChip: {
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: 18,
      backgroundColor: colors.softSage,
    },

    filterChipActive: {
      backgroundColor: '#236B65',
    },

    filterChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.forest,
    },

    filterChipTextActive: {
      color: '#FFFFFF',
    },

    searchContainer: {
      height: 48,
      backgroundColor: colors.white,
      borderWidth: 1,
      borderColor: isDark ? '#465A53' : '#D9DED5',
      borderRadius: 13,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      marginBottom: 20,
    },

    searchInput: {
      flex: 1,
      fontSize: 13,
      color: colors.forest,
      marginLeft: 10,
      paddingVertical: 8,
    },

    historyList: {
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

    cardActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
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

    deleteButton: {
      width: 30,
      height: 30,
      justifyContent: 'center',
      alignItems: 'center',
    },

    emptyContainer: {
      alignItems: 'center',
      paddingVertical: 40,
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
      marginTop: 12,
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

    favoritesButton: {
      height: 46,
      backgroundColor: '#236B65',
      borderRadius: 25,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: 22,
    },

    favoritesButtonText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#FFFFFF',
    },
  });
