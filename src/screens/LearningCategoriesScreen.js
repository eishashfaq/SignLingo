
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
  COLORS,
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

const CATEGORIES = [
  {
    id: '1',
    title: 'Alphabet',
    lessons: '8 lessons',
    background: '#E3EBE1',
    locked: false,
  },
  {
    id: '2',
    title: 'Numbers',
    lessons: '5 lessons',
    background: '#E8EDE4',
    locked: false,
  },
  {
    id: '3',
    title: 'Greetings',
    lessons: '6 lessons',
    background: '#F0EDE3',
    locked: false,
  },
  {
    id: '4',
    title: 'Introductions',
    lessons: '4 lessons',
    background: '#E3EBE1',
    locked: false,
  },
  {
    id: '5',
    title: 'Family',
    lessons: '7 lessons',
    background: '#E8EDE4',
    locked: false,
  },
  {
    id: '6',
    title: 'Food',
    lessons: 'Locked',
    background: '#F0EDE3',
    locked: true,
  },
];

export default function LearningCategoriesScreen({ navigation }) {
  const insets = useSafeAreaInsets();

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
      {/* Back Arrow */}
      <Pressable
        style={styles.backButton}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Back to Your Path"
      >
        <Ionicons
          name="arrow-back"
          size={22}
          color={COLORS.forest}
        />
      </Pressable>

      {/* Categories Heading and Beginner Badge */}
      <View style={styles.header}>
        <Text style={styles.title}>Categories</Text>

        <View style={styles.levelBadge}>
          <Text style={styles.levelBadgeText}>Beginner</Text>
        </View>
      </View>

      {/* Category Cards */}
      <View style={styles.categoriesContainer}>
        {CATEGORIES.map((category) => (
          <View
            key={category.id}
            style={[
              styles.categoryCard,
              { backgroundColor: category.background },
            ]}
          >
            <View style={styles.cardTopRow}>
              <Text style={styles.categoryTitle}>
                {category.title}
              </Text>

              {category.locked && (
                <Ionicons
                  name="lock-closed"
                  size={15}
                  color="#928A78"
                />
              )}
            </View>

            <Text
              style={[
                styles.categoryLessons,
                category.locked && styles.lockedText,
              ]}
            >
              {category.lessons}
            </Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.ivory,
  },

  content: {
    paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
  },

  backButton: {
    width: 35,
    height: 35,
    justifyContent: 'center',
    alignItems: 'flex-start',
    marginBottom: 20,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },

  title: {
    fontSize: 23,
    fontWeight: '800',
    color: COLORS.forest,
  },

  levelBadge: {
    backgroundColor: '#E9AD43',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
  },

  levelBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.forest,
  },

  categoriesContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
  },

  categoryCard: {
    width: '48%',
    minHeight: 105,
    borderRadius: 15,
    padding: 14,
    justifyContent: 'center',
  },

  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  categoryTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.forest,
    flexShrink: 1,
  },

  categoryLessons: {
    fontSize: 11,
    color: COLORS.deepTeal,
    marginTop: 9,
  },

  lockedText: {
    color: '#928A78',
  },
});
