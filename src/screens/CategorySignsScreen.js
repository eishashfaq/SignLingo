import React from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SCREEN_HORIZONTAL_MARGIN, getTabBarContentPadding } from '../constants/layout';
import { useAppTheme } from '../context/ThemeContext';
import { SIGN_VIDEOS } from '../data/signVideos';

export default function CategorySignsScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);
  const category = route?.params?.category || { title: 'Category', signs: [] };
  const signs = Array.isArray(category.signs) ? category.signs : [];

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 10, paddingBottom: getTabBarContentPadding(insets.bottom) }]}
      showsVerticalScrollIndicator={false}
    >
      <Pressable style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back to categories">
        <Ionicons name="arrow-back" size={22} color={colors.forest} />
      </Pressable>

      <Text style={styles.title}>{category.title}</Text>
      <Text style={styles.subtitle}>Select a sign to view its ASL demonstration video.</Text>

      <View style={styles.list}>
        {signs.map((sign) => {
          const normalized = String(sign).toLowerCase();
          const available = Boolean(SIGN_VIDEOS[normalized]);
          return (
            <Pressable
              key={normalized}
              style={[styles.card, !available && styles.cardDisabled]}
              onPress={() => navigation.navigate('SignDemonstration', { sign, categoryTitle: category.title })}
              accessibilityRole="button"
              accessibilityLabel={`${sign}${available ? '' : ', video unavailable'}`}
            >
              <View style={styles.row}>
                <Text style={styles.signText}>{normalized.charAt(0).toUpperCase() + normalized.slice(1)}</Text>
                {available ? (
                  <Ionicons name="play-circle-outline" size={22} color={colors.deepTeal} />
                ) : (
                  <Text style={styles.unavailable}>No video</Text>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.ivory },
    content: { paddingHorizontal: SCREEN_HORIZONTAL_MARGIN },
    backButton: { width: 35, height: 35, justifyContent: 'center', alignItems: 'flex-start', marginBottom: 10 },
    title: { fontSize: 25, fontWeight: '800', color: colors.forest },
    subtitle: { fontSize: 12, color: colors.deepTeal, marginTop: 6, marginBottom: 18, lineHeight: 18 },
    list: { gap: 10 },
    card: {
      backgroundColor: colors.white,
      borderRadius: 13,
      paddingHorizontal: 14,
      paddingVertical: 14,
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#E8E9E1',
    },
    cardDisabled: { opacity: 0.7 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    signText: { fontSize: 14, fontWeight: '700', color: colors.forest, textTransform: 'capitalize' },
    unavailable: { fontSize: 10, color: colors.terracotta, fontWeight: '700' },
  });
