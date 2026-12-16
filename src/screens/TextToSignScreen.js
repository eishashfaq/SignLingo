
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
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

const SUGGESTIONS = ['Hello', 'All', 'Water'];

export default function TextToSignScreen({ onBack, onShowSigns }) {
  const insets = useSafeAreaInsets();

  const [inputText, setInputText] = useState('');

  const { colors, isDark } = useAppTheme();
  const styles = createStyles(colors, isDark);

  const handleSuggestion = (phrase) => {
    setInputText(phrase);
  };

  const handleShowSigns = () => {
    if (inputText.trim().length === 0) {
      return;
    }

    onShowSigns(inputText.trim());
  };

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
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back to dashboard"
        >
          <Ionicons
            name="arrow-back"
            size={22}
            color={colors.forest}
          />
        </Pressable>

        <Text style={styles.title}>Text to Sign</Text>
      </View>

      {/* Text Input */}
      <TextInput
        style={styles.textInput}
        placeholder="Type a word..."
        placeholderTextColor={isDark ? '#AAB8B1' : '#929A91'}
        value={inputText}
        onChangeText={setInputText}
        multiline
      />

      {/* Suggested Words */}
      <View style={styles.suggestionsContainer}>
        {SUGGESTIONS.map((phrase) => (
          <Pressable
            key={phrase}
            style={[
              styles.suggestionChip,
              inputText === phrase && styles.selectedChip,
            ]}
            onPress={() => handleSuggestion(phrase)}
          >
            <Text
              style={[
                styles.suggestionText,
                inputText === phrase && styles.selectedChipText,
              ]}
            >
              {phrase}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Show Signs Button */}
      <Pressable
        style={styles.primaryButton}
        onPress={handleShowSigns}
      >
        <Text style={styles.primaryButtonText}>Show Signs</Text>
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
      flexDirection: 'column',
      alignItems: 'flex-start',
      marginBottom: 16,
      gap: 4,
    },

    backButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
    },

    title: {
      fontSize: 23,
      fontWeight: '800',
      color: colors.forest,
    },

    textInput: {
      width: '100%',
      minHeight: 65,
      maxHeight: 110,
      backgroundColor: colors.white,
      borderWidth: 1,
      borderColor: isDark ? '#465A53' : '#D9DED5',
      borderRadius: 12,
      paddingHorizontal: 15,
      paddingVertical: 13,
      fontSize: 14,
      color: colors.forest,
      textAlignVertical: 'top',
    },

    suggestionsContainer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 13,
      marginBottom: 15,
    },

    suggestionChip: {
      backgroundColor: colors.marigold,
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: 20,
    },

    selectedChip: {
      // Fixed dark teal so selected text stays fully white in both modes.
      backgroundColor: '#173F3B',
    },

    suggestionText: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? '#173F3B' : colors.forest,
    },

    selectedChipText: {
      color: '#FFFFFF',
    },

    primaryButton: {
      width: '100%',
      height: 43,
      backgroundColor: '#236B65',
      borderRadius: 25,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 17,
    },

    primaryButtonText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
  });
