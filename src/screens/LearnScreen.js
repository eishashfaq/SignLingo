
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
    title: 'Beginner',
    subtitle: 'Alphabet, numbers, greetings',
    status: 'In Progress',
    icon: 'leaf-outline',
    background: '#E3EBE1',
  },
  {
    id: '2',
    title: 'Intermediate',
    subtitle: 'Food, colors, time',
    status: 'Complete Level 1 to unlock',
    icon: 'trending-up-outline',
    background: '#E8EDE4',
  },
  {
    id: '3',
    title: 'Advanced',
    subtitle: 'Conversations and phrases',
    status: 'Locked',
    icon: 'trophy-outline',
    background: '#F0EDE3',
  },
];

export default function LearnScreen({ navigation }) {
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
        onPress={() => navigation.getParent()?.navigate('Home')}
        accessibilityRole="button"
        accessibilityLabel="Back to Home"
      >
        <Ionicons
          name="arrow-back"
          size={22}
          color={COLORS.forest}
        />
      </Pressable>

      {/* Page Heading */}
      <View style={styles.header}>
        <Text style={styles.title}>Learn SL</Text>

        <Text style={styles.subtitle}>
          Build your sign language skills step by step.
        </Text>
      </View>

      {/* Continue Learning Card */}
      <Pressable style={styles.continueCard}>
        <Text style={styles.continueTitle}>
          Continue Learning
        </Text>

        <Text style={styles.continueLesson}>
          Lesson 3 of 8
        </Text>

        <View style={styles.progressBackground}>
          <View style={styles.progressFill} />
        </View>

        <View style={styles.continueBottomRow}>
          <Text style={styles.continueLevel}>
            Level 1 · Beginner
          </Text>

          <Ionicons
            name="arrow-forward-circle"
            size={27}
            color={COLORS.marigold}
          />
        </View>
      </Pressable>

      {/* Learning Levels Heading */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>
          Your Learning Path
        </Text>

        <Text style={styles.sectionSubtitle}>
          Three levels to master SL
        </Text>
      </View>

      {/* Learning Level Cards */}
      <View style={styles.levelsContainer}>
        {LEVELS.map((level) => (
          <Pressable
            key={level.id}
            style={[
              styles.levelCard,
              { backgroundColor: level.background },
            ]}
            disabled={level.id !== '1'}
            onPress={() => navigation.navigate('LearningLevels')}
            accessibilityRole="button"
            accessibilityLabel={`${level.title}, ${level.status}`}
          >
            <View style={styles.levelDetails}>
              <Text style={styles.levelTitle}>
                {level.title}
              </Text>

              <Text style={styles.levelSubtitle}>
                {level.subtitle}
              </Text>

              <Text
                style={[
                  styles.levelStatus,
                  level.id === '3' && styles.lockedStatus,
                ]}
              >
                {level.status}
              </Text>
            </View>

            <Ionicons
              name={level.icon}
              size={25}
              color={
                level.id === '3'
                  ? '#A69D88'
                  : COLORS.deepTeal
              }
            />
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
    marginBottom: 4,
  },

  header: {
    marginBottom: 16,
  },

  title: {
    fontSize: 23,
    fontWeight: '800',
    color: COLORS.forest,
  },

  subtitle: {
    fontSize: 12,
    color: COLORS.deepTeal,
    marginTop: 5,
  },

  continueCard: {
    backgroundColor: COLORS.forest,
    borderRadius: 17,
    padding: 17,
    marginBottom: 27,
  },

  continueTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  continueLesson: {
    fontSize: 11,
    color: COLORS.softSage,
    marginTop: 5,
  },

  progressBackground: {
    height: 7,
    backgroundColor: '#FFFFFF35',
    borderRadius: 10,
    marginTop: 14,
    overflow: 'hidden',
  },

  progressFill: {
    width: '37.5%',
    height: '100%',
    backgroundColor: COLORS.marigold,
    borderRadius: 10,
  },

  continueBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 13,
  },

  continueLevel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.softSage,
  },

  sectionHeader: {
    marginBottom: 15,
  },

  sectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.forest,
  },

  sectionSubtitle: {
    fontSize: 11,
    color: COLORS.deepTeal,
    marginTop: 4,
  },

  levelsContainer: {
    gap: 13,
  },

  levelCard: {
    minHeight: 91,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  levelDetails: {
    flex: 1,
    marginRight: 15,
  },

  levelTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.forest,
  },

  levelSubtitle: {
    fontSize: 10,
    color: COLORS.deepTeal,
    marginTop: 4,
  },

  levelStatus: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.deepTeal,
    marginTop: 6,
  },

  lockedStatus: {
    color: '#928A78',
  },
});
