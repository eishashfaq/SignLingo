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

const LEVELS = [
  {
    id: '1',
    title: 'Beginner',
    subtitle: 'Alphabet, numbers, greetings',
    status: 'Available',
    icon: 'leaf-outline',
  },
  {
    id: '2',
    title: 'Intermediate',
    subtitle: 'Everyday words and phrases',
    status: 'Coming soon',
    icon: 'trending-up-outline',
  },
  {
    id: '3',
    title: 'Advanced',
    subtitle: 'Conversations and practice',
    status: 'Coming soon',
    icon: 'trophy-outline',
  },
];

export default function LearnScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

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
      <Pressable
        style={styles.backButton}
        onPress={() => navigation.getParent()?.navigate('Home')}
        accessibilityRole="button"
        accessibilityLabel="Back to Home"
      >
        <Ionicons name="arrow-back" size={22} color={colors.forest} />
      </Pressable>

      <View style={styles.header}>
        <Text style={styles.title}>Learn ASL</Text>
        <Text style={styles.subtitle}>
          Practice American Sign Language step by step. This section uses available in-app learning content.
        </Text>
      </View>

      <Pressable
        style={styles.continueCard}
        onPress={() => navigation.navigate('LearningLevels')}
        accessibilityRole="button"
        accessibilityLabel="Open learning path"
      >
        <Text style={styles.continueTitle}>Start Learning</Text>
        <Text style={styles.continueLesson}>Beginner path • Practice with sign videos</Text>
        <View style={styles.progressBackground}>
          <View style={styles.progressFill} />
        </View>
        <View style={styles.continueBottomRow}>
          <Text style={styles.continueLevel}>Level 1: Beginner</Text>
          <Ionicons name="arrow-forward-circle" size={27} color={colors.marigold} />
        </View>
      </Pressable>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Your Learning Path</Text>
        <Text style={styles.sectionSubtitle}>Three levels planned for ASL learning</Text>
      </View>

      <View style={styles.levelsContainer}>
        {LEVELS.map((level) => {
          const locked = level.id !== '1';
          return (
            <Pressable
              key={level.id}
              style={[styles.levelCard, locked && styles.levelCardLocked]}
              disabled={locked}
              onPress={() => navigation.navigate('LearningLevels')}
              accessibilityRole="button"
              accessibilityLabel={`${level.title}, ${level.status}`}
            >
              <View style={styles.levelDetails}>
                <Text style={styles.levelTitle}>{level.title}</Text>
                <Text style={styles.levelSubtitle}>{level.subtitle}</Text>
                <Text style={[styles.levelStatus, locked && styles.lockedStatus]}>{level.status}</Text>
              </View>
              <Ionicons
                name={level.icon}
                size={25}
                color={locked ? (isDark ? '#8FA39A' : '#A69D88') : colors.deepTeal}
              />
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
    backButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
      marginBottom: 4,
    },
    header: { marginBottom: 16 },
    title: { fontSize: 25, fontWeight: '800', color: colors.forest },
    subtitle: { fontSize: 12, color: colors.deepTeal, marginTop: 6, lineHeight: 18 },
    continueCard: {
      backgroundColor: colors.forest,
      borderRadius: 17,
      padding: 17,
      marginBottom: 27,
    },
    continueTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
    continueLesson: { fontSize: 11, color: colors.softSage, marginTop: 5 },
    progressBackground: {
      height: 7,
      backgroundColor: '#FFFFFF35',
      borderRadius: 10,
      marginTop: 14,
      overflow: 'hidden',
    },
    progressFill: {
      width: '20%',
      height: '100%',
      backgroundColor: colors.marigold,
      borderRadius: 10,
    },
    continueBottomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 13,
    },
    continueLevel: { fontSize: 11, fontWeight: '600', color: colors.softSage },
    sectionHeader: { marginBottom: 15 },
    sectionTitle: { fontSize: 19, fontWeight: '800', color: colors.forest },
    sectionSubtitle: { fontSize: 11, color: colors.deepTeal, marginTop: 4 },
    levelsContainer: { gap: 13 },
    levelCard: {
      minHeight: 91,
      borderRadius: 14,
      paddingHorizontal: 16,
      paddingVertical: 13,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.softSage,
    },
    levelCardLocked: {
      backgroundColor: isDark ? '#243332' : '#F0EDE3',
      opacity: 0.85,
    },
    levelDetails: { flex: 1, marginRight: 15 },
    levelTitle: { fontSize: 14, fontWeight: '800', color: colors.forest },
    levelSubtitle: { fontSize: 10, color: colors.deepTeal, marginTop: 4 },
    levelStatus: { fontSize: 9, fontWeight: '700', color: colors.deepTeal, marginTop: 6 },
    lockedStatus: { color: isDark ? '#A8B8AF' : '#928A78' },
  });
