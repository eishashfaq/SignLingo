
import React, { useState } from 'react';

import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

export default function EditProfileScreen({ navigation }) {
  const { colors } = useAppTheme();
  const { user, updateProfile } = useAuth();
  const insets = useSafeAreaInsets();

  const [displayName, setDisplayName] = useState(
    user?.display_name || user?.full_name || ''
  );

  const email = user?.email || '';

  const [focusedField, setFocusedField] = useState('');
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const styles = createStyles(colors);

  const initial =
    displayName.trim().charAt(0).toUpperCase() || 'U';

  const handleSave = async () => {
    Keyboard.dismiss();

    const newErrors = {};

    if (!displayName.trim()) {
      newErrors.displayName = 'Display name is required.';
    }

    setErrors(newErrors);
    setSubmitError('');

    if (Object.keys(newErrors).length > 0 || isSaving) return;

    setIsSaving(true);

    try {
      await updateProfile({
        displayName: displayName.trim(),
      });

      navigation.goBack();
    } catch (error) {
      setSubmitError(
        error?.message || 'Unable to update your profile right now.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        // Android: 'height' resizes the screen during stack push/pop transitions and causes visible jumps.
        // Keep padding on iOS only; Android uses scroll/padding adjustments.
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: insets.top + 10,
              paddingBottom: getTabBarContentPadding(insets.bottom),
            },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.container}>

            {/* Header */}
            <View style={styles.header}>
              <Pressable
                style={styles.backButton}
                onPress={() => navigation.goBack()}
                hitSlop={10}
              >
                <Ionicons
                  name="arrow-back"
                  size={22}
                  color={colors.forest}
                />
              </Pressable>

              <Text style={styles.screenTitle}>
                Edit Profile
              </Text>
            </View>

            {/* Profile Avatar */}
            <View style={styles.avatarSection}>
              <View style={styles.avatar}>
                <Text style={styles.avatarInitial}>
                  {initial}
                </Text>
              </View>
            </View>

            {!!submitError && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>
                  {submitError}
                </Text>
              </View>
            )}

            {/* Profile Form */}
            <View style={styles.form}>

              {/* Display Name */}
              <View style={styles.fieldContainer}>
                <Text style={styles.label}>
                  Display Name
                </Text>

                <TextInput
                  style={[
                    styles.input,
                    focusedField === 'displayName' &&
                      styles.inputFocused,
                    errors.displayName && styles.inputError,
                  ]}
                  value={displayName}
                  onChangeText={(text) => {
                    setDisplayName(text);

                    if (submitError) {
                      setSubmitError('');
                    }

                    if (errors.displayName) {
                      setErrors(previous => ({
                        ...previous,
                        displayName: '',
                      }));
                    }
                  }}
                  placeholder="Enter your display name"
                  placeholderTextColor={colors.mutedSage}
                  autoCapitalize="words"
                  autoCorrect={false}
                  selectionColor={colors.forest}
                  cursorColor={colors.forest}
                  onFocus={() => setFocusedField('displayName')}
                  onBlur={() => setFocusedField('')}
                />

                {!!errors.displayName && (
                  <Text style={styles.errorText}>
                    {errors.displayName}
                  </Text>
                )}
              </View>

              {/* Read-only Email */}
              <View style={styles.fieldContainer}>
                <Text style={styles.label}>
                  Email Address
                </Text>

                <View style={styles.readOnlyInput}>
                  <Text style={styles.readOnlyText}>
                    {email}
                  </Text>
                </View>

                <Text style={styles.helperText}>
                  Account email address cannot be changed.
                </Text>
              </View>

            </View>

            {/* Save Changes Button */}
            <Pressable
              style={[
                styles.saveChangesButton,
                isSaving && styles.saveChangesButtonDisabled,
              ]}
              onPress={handleSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.saveChangesText}>
                  Save Changes
                </Text>
              )}
            </Pressable>

          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.ivory,
    },

    keyboardView: {
      flex: 1,
    },

    scrollContent: {
      flexGrow: 1,
      paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    },

    container: {
      flexGrow: 1,
    },

    header: {
      marginBottom: 22,
    },

    backButton: {
      width: 35,
      height: 35,
      justifyContent: 'center',
      alignItems: 'flex-start',
      marginBottom: 5,
    },

    screenTitle: {
      fontSize: 25,
      fontWeight: '800',
      color: colors.forest,
    },

    avatarSection: {
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 8,
      marginBottom: 32,
    },

    avatar: {
      width: 106,
      height: 106,
      borderRadius: 53,
      backgroundColor: colors.marigold,
      borderWidth: 5,
      borderColor: colors.ivory,
      justifyContent: 'center',
      alignItems: 'center',
    },

    avatarInitial: {
      width: '100%',
      textAlign: 'center',
      textAlignVertical: 'center',
      includeFontPadding: false,
      fontSize: 51,
      lineHeight: 60,
      fontWeight: '800',
      color: colors.forest,
    },

    form: {
      width: '100%',
    },

    fieldContainer: {
      marginBottom: 20,
    },

    label: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.forest,
      marginBottom: 9,
      marginLeft: 5,
    },

    input: {
      height: 54,
      width: '100%',
      backgroundColor: colors.white,
      borderWidth: 1.3,
      borderColor: colors.softSage,
      borderRadius: 27,
      paddingHorizontal: 18,
      fontSize: 14,
      color: colors.forest,
    },

    inputFocused: {
      borderColor: colors.deepTeal,
      borderWidth: 1.6,
    },

    inputError: {
      borderColor: '#D64040',
    },

    errorText: {
      color: '#D64040',
      fontSize: 12,
      marginTop: 7,
      marginLeft: 8,
    },

    saveChangesButton: {
      height: 54,
      backgroundColor: '#236B65',
      opacity: 1,
      borderRadius: 27,
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: 16,
      elevation: 3,
      shadowColor: '#000',
      shadowOffset: {
        width: 0,
        height: 3,
      },
      shadowOpacity: 0.12,
      shadowRadius: 5,
    },

    saveChangesText: {
      color: '#FFFFFF',
      opacity: 1,
      fontSize: 16,
      fontWeight: '600',
    },

    saveChangesButtonDisabled: {
      opacity: 0.65,
    },

    readOnlyInput: {
      height: 54,
      width: '100%',
      backgroundColor: colors.softSage,
      borderWidth: 1.3,
      borderColor: colors.softSage,
      borderRadius: 27,
      paddingHorizontal: 18,
      justifyContent: 'center',
    },

    readOnlyText: {
      fontSize: 14,
      color: colors.forest,
      opacity: 0.78,
    },

    helperText: {
      fontSize: 11,
      color: colors.deepTeal,
      marginTop: 6,
      marginLeft: 8,
    },

    errorBanner: {
      backgroundColor: '#FDF1F1',
      borderColor: '#E5A3A3',
      borderWidth: 1,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      marginBottom: 16,
    },

    errorBannerText: {
      color: '#B43232',
      fontSize: 13,
      textAlign: 'center',
      fontWeight: '600',
    },
  });
