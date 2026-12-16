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
    title: '1. Beginner',
    subtitle: 'Alphabet, numbers, greetings',
    backgroundKey: 'softSage',
    locked: false,
  },
  {
    id: '2',
    title: '2. Intermediate',
    subtitle: 'Complete Level 1 to unlock',
    backgroundKey: 'muted',
    locked: true,
  },
  {
    id: '3',
    title: '3. Advanced',
    subtitle: 'Locked',
    backgroundKey: 'muted2',
    locked: true,
  },
];

export default function LearningLevelsScreen({ navigation }) {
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
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Back to Learn"
      >
        <Ionicons name="arrow-back" size={22} color={colors.forest} />
      </Pressable>

      <View style={styles.header}>
        <Text style={styles.title}>Your Path</Text>
        <Text style={styles.subtitle}>Start with Beginner and learn at your own pace.</Text>
      </View>

      <View style={styles.levelsContainer}>
        {LEVELS.map((level) => (
          <Pressable
            key={level.id}
            style={[
              styles.levelCard,
              {
                backgroundColor:
                  level.backgroundKey === 'softSage'
                    ? colors.softSage
                    : isDark
                    ? '#243332'
                    : level.backgroundKey === 'muted'
                    ? '#E8EDE4'
                    : '#F0EDE3',
                opacity: level.locked ? 0.75 : 1,
              },
            ]}
            disabled={level.locked}
            onPress={() => navigation.navigate('LearningCategories')}
            accessibilityRole="button"
            accessibilityLabel={`${level.title}, ${level.subtitle}`}
          >
            <View style={styles.levelDetails}>
              <Text style={styles.levelTitle}>{level.title}</Text>
              <Text style={styles.levelSubtitle}>{level.subtitle}</Text>
            </View>
            {level.locked ? (
              <Ionicons name="lock-closed-outline" size={20} color={colors.deepTeal} />
            ) : (
              <Ionicons name="chevron-forward" size={20} color={colors.deepTeal} />
            )}
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.ivory },
    content: { paddingHorizontal: SCREEN_HORIZONTAL_MARGIN },
    backButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
      marginBottom: 10,
    },
    header: { marginBottom: 22 },
    title: { fontSize: 25, fontWeight: '800', color: colors.forest },
    subtitle: { fontSize: 12, color: colors.deepTeal, marginTop: 6, lineHeight: 18 },
    levelsContainer: { gap: 15 },
    levelCard: {
      minHeight: 92,
      borderRadius: 15,
      paddingHorizontal: 17,
      paddingVertical: 16,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    levelDetails: { flex: 1, justifyContent: 'center', paddingRight: 12 },
    levelTitle: { fontSize: 15, fontWeight: '800', color: colors.forest },
    levelSubtitle: { fontSize: 11, color: colors.deepTeal, marginTop: 7 },
  });
