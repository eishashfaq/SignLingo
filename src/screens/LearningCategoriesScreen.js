import React from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';
import { useAppTheme } from '../context/ThemeContext';
import { SIGN_VIDEOS } from '../data/signVideos';

const CATEGORIES = [
  { id: 'alphabet', title: 'Alphabet', signs: ['a','b','c','d','e','f','g','h'] },
  { id: 'numbers', title: 'Numbers', signs: ['zero','one','two','three','four','five','six','seven','eight','nine'] },
  { id: 'greetings', title: 'Greetings', signs: ['hello','thankyou','please','yes','no','welcome'] },
  { id: 'family', title: 'Family', signs: ['mother','father','sister','brother','grandma','grandpa','family'] },
  { id: 'daily', title: 'Daily Words', signs: ['water','food','help','home','school','bath','bed'] },
  { id: 'feelings', title: 'Feelings', signs: ['happy','sad','fine','tired','love'] },
];

export default function LearningCategoriesScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  const availableCount = (signs) =>
    signs.filter((s) => Boolean(SIGN_VIDEOS[s.toLowerCase()])).length;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 10, paddingBottom: getTabBarContentPadding(insets.bottom) },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <Pressable
        style={styles.backButton}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Back to Your Path"
      >
        <Ionicons name="arrow-back" size={22} color={colors.forest} />
      </Pressable>

      <View style={styles.header}>
        <Text style={styles.title}>Categories</Text>
        <View style={styles.levelBadge}>
          <Text style={styles.levelBadgeText}>Beginner</Text>
        </View>
      </View>

      <Text style={styles.note}>
        Tap a category to practice signs. Available signs open as video demonstrations.
      </Text>

      <View style={styles.categoriesContainer}>
        {CATEGORIES.map((category) => {
          const count = availableCount(category.signs);
          return (
            <Pressable
              key={category.id}
              style={styles.categoryCard}
              onPress={() => navigation.navigate('CategorySigns', { category })}
              accessibilityRole="button"
              accessibilityLabel={`${category.title}, ${count} available signs`}
            >
              <View style={styles.cardTopRow}>
                <Text style={styles.categoryTitle}>{category.title}</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.deepTeal} />
              </View>
              <Text style={styles.categoryLessons}>{category.signs.length} signs</Text>
              <Text style={styles.categoryAvailable}>{count} video(s) available</Text>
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
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
    title: { fontSize: 25, fontWeight: '800', color: colors.forest },
    levelBadge: { backgroundColor: colors.marigold, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7 },
    levelBadgeText: { fontSize: 9, fontWeight: '700', color: '#173F3B' },
    note: { fontSize: 12, color: colors.deepTeal, marginBottom: 18, lineHeight: 18 },
    categoriesContainer: { gap: 12 },
    categoryCard: {
      minHeight: 84,
      borderRadius: 15,
      padding: 14,
      justifyContent: 'center',
      backgroundColor: colors.softSage,
      borderWidth: 1,
      borderColor: isDark ? '#354642' : '#E2E8DD',
    },
    cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    categoryTitle: { fontSize: 14, fontWeight: '800', color: colors.forest, flexShrink: 1 },
    categoryLessons: { fontSize: 11, color: colors.deepTeal, marginTop: 8 },
    categoryAvailable: { fontSize: 10, color: colors.forest, opacity: 0.7, marginTop: 4 },
  });
