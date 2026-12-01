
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

const LEVELS = [
  {
    id: '1',
    title: '1 · Beginner',
    subtitle: '5 categories · 62% done',
    background: COLORS.softSage,
    locked: false,
  },
  {
    id: '2',
    title: '2 · Intermediate',
    subtitle: 'Complete Level 1 to unlock',
    background: '#E8EDE4',
    locked: true,
  },
  {
    id: '3',
    title: '3 · Advanced',
    subtitle: 'Locked',
    background: '#F0EDE3',
    locked: true,
  },
];

export default function LearningLevelsScreen({ navigation }) {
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
      {/* Back Arrow Only */}
      <Pressable
        style={styles.backButton}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Back to Learn SL"
      >
        <Ionicons
          name="arrow-back"
          size={22}
          color={COLORS.forest}
        />
      </Pressable>

      {/* Page Heading */}
      <View style={styles.header}>
        <Text style={styles.title}>Your path</Text>
      </View>

      {/* Learning Levels */}
      <View style={styles.levelsContainer}>
        {LEVELS.map((level) => (
          <Pressable
            key={level.id}
            style={[
              styles.levelCard,
              { backgroundColor: level.background },
            ]}
            disabled={level.locked}
            onPress={() => navigation.navigate('LearningCategories')}
            accessibilityRole="button"
            accessibilityLabel={`${level.title}, ${level.subtitle}`}
          >
            <View style={styles.levelDetails}>
              <Text style={styles.levelTitle}>
                {level.title}
              </Text>

              <Text style={styles.levelSubtitle}>
                {level.subtitle}
              </Text>
            </View>
          </Pressable>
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
    marginBottom: 22,
  },

  title: {
    fontSize: 23,
    fontWeight: '800',
    color: COLORS.forest,
  },

  levelsContainer: {
    gap: 15,
  },

  levelCard: {
    minHeight: 92,
    borderRadius: 15,
    paddingHorizontal: 17,
    paddingVertical: 16,
    justifyContent: 'center',
  },

  levelDetails: {
    flex: 1,
    justifyContent: 'center',
  },

  levelTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.forest,
  },

  levelSubtitle: {
    fontSize: 11,
    color: COLORS.deepTeal,
    marginTop: 7,
  },
});
