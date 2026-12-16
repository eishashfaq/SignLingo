import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

import { useAppTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import {
  loadHistoryOfflineFirst,
  refreshHistoryFromServer,
  deleteHistoryItemsOfflineFirst,
  clearHistoryOfflineFirst,
  syncPendingOperations,
} from '../services/offlineData';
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
  const { user } = useAuth();
  const [searchText, setSearchText] = useState('');
  const [eventTypeFilter, setEventTypeFilter] = useState(null);
  const [historyItems, setHistoryItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const historyItemsRef = useRef([]);
  useEffect(() => {
    historyItemsRef.current = historyItems;
  }, [historyItems]);

  // Header menu / selection mode.
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [isDeleting, setIsDeleting] = useState(false);

  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  // Safety net for builds where safe-area insets report 0 while the status bar
  // is still translucent: land on max(inset, real status bar height), never double.
  const statusBarFallback =
    Platform.OS === 'android'
      ? Math.max(0, (RNStatusBar.currentHeight || 0) - insets.top)
      : 0;

  const loadHistory = useCallback(
    async ({ refresh = false } = {}) => {
      const userId = user?.id == null ? null : String(user.id);
      if (!userId) {
        setHistoryItems([]);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const hasExisting = historyItemsRef.current.length > 0;
      // Only show blocking loader when there is no cached/visible data.
      if (refresh) {
        setIsRefreshing(true);
      } else if (!hasExisting) {
        setIsLoading(true);
      }
      setErrorMessage('');

      try {
        const local = await loadHistoryOfflineFirst({
          userId,
          eventType: eventTypeFilter,
          limit: 50,
          offset: 0,
        });
        const localItems = local.items || [];
        setHistoryItems(localItems);
        if (localItems.length > 0) {
          setIsLoading(false);
        }

        try {
          const refreshed = await refreshHistoryFromServer({
            userId,
            eventType: eventTypeFilter,
            limit: 50,
            offset: 0,
          });
          setHistoryItems(refreshed.items || []);
          setErrorMessage('');
        } catch (error) {
          // Keep cached data visible offline; only surface error when no cached data exists.
          if (localItems.length === 0) {
            setErrorMessage(
              error?.message || 'Unable to load your translation history.'
            );
          }
        }
      } catch (error) {
        if (historyItemsRef.current.length === 0) {
          setErrorMessage(
            error?.message || 'Unable to load your translation history.'
          );
        }
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [eventTypeFilter, user]
  );

  useFocusEffect(
    useCallback(() => {
      loadHistory();
      if (user?.id != null) {
        syncPendingOperations(String(user.id)).catch(() => {});
      }

      // Reset temporary selection/menu state whenever leaving History.
      return () => {
        setMenuOpen(false);
        setSelectionMode(false);
        setSelectedIds([]);
      };
    }, [loadHistory, user])
  );

  const filteredHistory = useMemo(
    () =>
      historyItems.filter((item) =>
        String(item.result_label || '')
          .toLowerCase()
          .includes(searchText.trim().toLowerCase())
      ),
    [historyItems, searchText]
  );

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds([]);
  }, []);

  const openMenu = () => {
    if (historyItems.length === 0 || isDeleting) return;
    setMenuOpen((v) => !v);
  };

  const startManualSelection = () => {
    setMenuOpen(false);
    setSelectionMode(true);
    setSelectedIds([]);
  };

  const toggleSelected = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };


  const handleDeleteAll = () => {
    if (historyItems.length === 0 || isDeleting) return;
    setMenuOpen(false);

    Alert.alert(
      'Delete All History',
      'This will permanently delete all saved translation history records from your account. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const userId = user?.id == null ? null : String(user.id);
            if (!userId) return;
            setIsDeleting(true);
            try {
              await clearHistoryOfflineFirst({ userId });
              setHistoryItems([]);
              exitSelectionMode();
            } catch (error) {
              Alert.alert(
                'Delete Failed',
                error?.message || 'Unable to clear history right now.'
              );
            } finally {
              setIsDeleting(false);
            }
          },
        },
      ]
    );
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0 || isDeleting) return;

    const count = selectedIds.length;

    Alert.alert(
      'Delete Selected',
      `Delete ${count} selected history ${count === 1 ? 'record' : 'records'}? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const userId = user?.id == null ? null : String(user.id);
            if (!userId) return;
            setIsDeleting(true);
            const idsToDelete = [...selectedIds];
            const { deletedIds, failedIds } = await deleteHistoryItemsOfflineFirst({
              userId,
              historyIds: idsToDelete,
            });

            if (deletedIds.length > 0) {
              const deletedSet = new Set(deletedIds.map(String));
              setHistoryItems((prev) => prev.filter((item) => !deletedSet.has(String(item.id))));
              setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(String(id))));
            }

            setIsDeleting(false);

            if (failedIds.length > 0) {
              Alert.alert(
                'Some Items Not Deleted',
                `${deletedIds.length} ${deletedIds.length === 1 ? 'record was' : 'records were'} deleted, but ${failedIds.length} could not be deleted. Please try again.`
              );
            } else {
              exitSelectionMode();
            }
          },
        },
      ]
    );
  };

  const renderHistoryCard = (item) => {
    const isSelected = selectedIds.includes(item.id);

    return (
      <Pressable
        key={item.id}
        style={[styles.historyCard, isSelected && styles.historyCardSelected]}
        onPress={selectionMode ? () => toggleSelected(item.id) : undefined}
        disabled={isDeleting && selectionMode}
        accessibilityRole={selectionMode ? 'checkbox' : undefined}
        accessibilityState={selectionMode ? { checked: isSelected } : undefined}
      >
        {selectionMode ? (
          <Pressable
            onPress={() => toggleSelected(item.id)}
            disabled={isDeleting}
            hitSlop={8}
            style={styles.selectionControl}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isSelected }}
            accessibilityLabel={`Select ${item.result_label}`}
          >
            <Ionicons
              name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
              size={22}
              color={isSelected ? colors.deepTeal : colors.mutedSage}
            />
          </Pressable>
        ) : null}

        <View style={styles.historyIcon}>
          <Ionicons
            name={formatEventTypeIcon(item.event_type)}
            size={21}
            color={colors.deepTeal}
          />
        </View>

        <View style={styles.historyDetails}>
          <Text style={styles.historyTitle} numberOfLines={2}>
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
    );
  };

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
          styles.content,
          {
            paddingTop: 10,
            paddingBottom: getTabBarContentPadding(0),
            flexGrow: 1,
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
        onScrollBeginDrag={() => menuOpen && setMenuOpen(false)}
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

            <View style={styles.headerAction}>
              {selectionMode ? (
                <Pressable
                  style={styles.cancelButton}
                  onPress={exitSelectionMode}
                  disabled={isDeleting}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel selection"
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </Pressable>
              ) : historyItems.length > 0 ? (
                <Pressable
                  style={styles.menuButton}
                  onPress={openMenu}
                  disabled={isDeleting}
                  accessibilityRole="button"
                  accessibilityLabel="History options"
                  accessibilityHint="Opens options to delete history records"
                >
                  <Ionicons
                    name="ellipsis-vertical"
                    size={22}
                    color={colors.forest}
                  />
                </Pressable>
              ) : null}
            </View>
          </View>

          {menuOpen && !selectionMode ? (
            <View style={styles.menuCard}>
              <Pressable
                style={styles.menuItem}
                onPress={handleDeleteAll}
                accessibilityRole="button"
                accessibilityLabel="Delete all history"
              >
                <Ionicons name="trash-outline" size={18} color={colors.terracotta} />
                <Text style={[styles.menuItemText, styles.menuItemDanger]}>Delete All</Text>
              </Pressable>
              <View style={styles.menuDivider} />
              <Pressable
                style={styles.menuItem}
                onPress={startManualSelection}
                accessibilityRole="button"
                accessibilityLabel="Select history records manually"
              >
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.forest} />
                <Text style={styles.menuItemText}>Select Manually</Text>
              </Pressable>
            </View>
          ) : null}

          {selectionMode ? (
            <View style={styles.selectionBar}>
              <Text style={styles.selectionCount}>
                {selectedIds.length} selected
              </Text>
              <Pressable
                onPress={handleDeleteSelected}
                disabled={selectedIds.length === 0 || isDeleting}
                style={[
                  styles.deleteSelectedAction,
                  (selectedIds.length === 0 || isDeleting) && styles.disabledAction,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Delete selected items"
              >
                <Ionicons
                  name="trash-outline"
                  size={16}
                  color={selectedIds.length === 0 || isDeleting ? colors.mutedSage : colors.terracotta}
                />
                <Text
                  style={[
                    styles.deleteSelectedActionText,
                    (selectedIds.length === 0 || isDeleting) && styles.disabledActionText,
                  ]}
                >
                  Delete Selected Items
                </Text>
              </Pressable>
            </View>
          ) : null}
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
                onPress={() => {
                  setMenuOpen(false);
                  setEventTypeFilter(option.value);
                }}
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
            onFocus={() => setMenuOpen(false)}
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
            filteredHistory.map(renderHistoryCard)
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

        {/* View Favorites (selection mode uses header delete action) */}
        {!selectionMode ? (
          <Pressable
            style={styles.favoritesButton}
            onPress={() => navigation.navigate('Favorites')}
            accessibilityRole="button"
          >
            <Text style={styles.favoritesButtonText}>
              View Favorites
            </Text>
          </Pressable>
        ) : null}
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

    content: {
      paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    },

    header: {
      marginBottom: 16,
      zIndex: 10,
    },

    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      minHeight: 38,
    },

    headerAction: {
      minHeight: 38,
      minWidth: 44,
      justifyContent: 'center',
      alignItems: 'flex-end',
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

    menuButton: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.white,
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#E8E9E1',
    },

    menuCard: {
      position: 'absolute',
      top: 78,
      right: 0,
      width: 190,
      backgroundColor: colors.white,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#E8E9E1',
      paddingVertical: 6,
      shadowColor: '#000',
      shadowOpacity: 0.12,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 6,
      zIndex: 20,
    },

    menuItem: {
      minHeight: 44,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },

    menuItemText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.forest,
    },

    menuItemDanger: {
      color: colors.terracotta,
    },

    menuDivider: {
      height: 1,
      backgroundColor: colors.softSage,
      marginHorizontal: 10,
    },

    cancelButton: {
      paddingHorizontal: 4,
      paddingVertical: 8,
      minHeight: 38,
      justifyContent: 'center',
    },

    cancelButtonText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.deepTeal,
    },

    selectionBar: {
      marginTop: 10,
      minHeight: 20,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },

    selectionCount: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.forest,
    },

    deleteSelectedAction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 2,
    },

    deleteSelectedActionText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.terracotta,
    },

    disabledAction: {
      opacity: 0.55,
    },

    disabledActionText: {
      color: colors.mutedSage,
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

    historyCardSelected: {
      borderColor: colors.deepTeal,
      backgroundColor: isDark ? '#223532' : '#F3F8F4',
    },

    selectionControl: {
      marginRight: 10,
      width: 28,
      alignItems: 'center',
      justifyContent: 'center',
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
      marginLeft: 8,
    },

    savedText: {
      fontSize: 9,
      fontWeight: '700',
      color: colors.deepTeal,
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
