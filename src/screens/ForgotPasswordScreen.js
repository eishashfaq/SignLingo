
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../constants/colors';
import {
  confirmPasswordReset,
  requestPasswordReset,
  verifyResetToken,
} from '../services/api';
import { validatePasswordStrength } from '../utils/passwordValidation';

export default function ForgotPasswordScreen({ onLogin }) {
  const [step, setStep] = useState('request');
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [focusedField, setFocusedField] = useState('');
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailInputRef = React.useRef(null);

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  const handleEmailChange = value => {
    setEmail(value);
    if (error) setError('');
  };

  const handleResetLink = async () => {
    Keyboard.dismiss();

    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedEmail) {
      setError('Email address is required.');
      return;
    }

    if (!emailPattern.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (isSubmitting) return;

    setError('');
    setInfoMessage('');
    setIsSubmitting(true);

    try {
      const response = await requestPasswordReset(trimmedEmail);
      setInfoMessage(
        response?.message ||
          'If an account exists with this email, password reset instructions have been sent.'
      );
      setStep('reset');
    } catch (apiError) {
      setError(
        apiError?.message ||
          'Unable to send password reset instructions right now.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReset = async () => {
    Keyboard.dismiss();

    const trimmedToken = resetToken.trim();

    if (!trimmedToken) {
      setError('Reset token is required.');
      return;
    }

    const strengthError = validatePasswordStrength(newPassword);

    if (strengthError) {
      setError(strengthError);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (isSubmitting) return;

    setError('');
    setIsSubmitting(true);

    try {
      await verifyResetToken(trimmedToken);

      await confirmPasswordReset({
        token: trimmedToken,
        newPassword,
      });

      Alert.alert(
        'Password Reset Successful',
        'Your password has been updated. Please log in with your new password.',
        [
          {
            text: 'OK',
            onPress: () => onLogin?.(),
          },
        ]
      );
    } catch (apiError) {
      setError(
        apiError?.message ||
          'The password reset token is invalid or has expired.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar
        backgroundColor={colors.ivory}
        barStyle="dark-content"
      />

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>

            {/* Logo */}
            <View style={styles.logoContainer}>
              <Image
                source={require('../../assets/images/signlingo-logo-final.png')}
                style={styles.logo}
                resizeMode="contain"
              />
            </View>

            {/* Heading */}
            <Text style={styles.heading}>
              {step === 'request' ? 'Forgot Password?' : 'Reset Password'}
            </Text>

            <Text style={styles.subtitle}>
              {step === 'request'
                ? "Enter your registered email address and we'll send password reset instructions."
                : 'Enter the reset token from your email along with your new password.'}
            </Text>

            {!!infoMessage && (
              <View style={styles.infoBanner}>
                <Text style={styles.infoBannerText}>
                  {infoMessage}
                </Text>
              </View>
            )}

            {step === 'request' ? (
              <View style={styles.form}>
                <View style={styles.fieldContainer}>
                  <Text style={styles.label}>
                    Email Address<Text style={styles.asterisk}> *</Text>
                  </Text>

                  <TextInput
                    ref={emailInputRef}
                    style={[
                      styles.input,
                      focusedField === 'email' && styles.inputFocused,
                      error && styles.inputError,
                    ]}
                    placeholder="Enter your registered email address"
                    placeholderTextColor="#9AA99A"
                    value={email}
                    onChangeText={handleEmailChange}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField('')}
                    returnKeyType="done"
                    onSubmitEditing={handleResetLink}
                  />

                  {!!error && (
                    <Text style={styles.errorText}>{error}</Text>
                  )}
                </View>

                <Pressable
                  style={[
                    styles.resetButton,
                    isSubmitting && styles.buttonDisabled,
                  ]}
                  onPress={handleResetLink}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.resetButtonText}>
                      Send Reset Instructions
                    </Text>
                  )}
                </Pressable>

                <Pressable
                  style={styles.switchModeButton}
                  onPress={() => {
                    setError('');
                    setInfoMessage('');
                    setStep('reset');
                  }}
                >
                  <Text style={styles.switchModeText}>
                    Already have a reset token? Enter it here
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.form}>
                {/* Reset Token */}
                <View style={styles.fieldContainer}>
                  <Text style={styles.label}>
                    Reset Token<Text style={styles.asterisk}> *</Text>
                  </Text>

                  <TextInput
                    style={[
                      styles.input,
                      focusedField === 'token' && styles.inputFocused,
                    ]}
                    placeholder="Paste your reset token"
                    placeholderTextColor="#9AA99A"
                    value={resetToken}
                    onChangeText={value => {
                      setResetToken(value);
                      if (error) setError('');
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    onFocus={() => setFocusedField('token')}
                    onBlur={() => setFocusedField('')}
                  />
                </View>

                {/* New Password */}
                <View style={styles.fieldContainer}>
                  <Text style={styles.label}>
                    New Password<Text style={styles.asterisk}> *</Text>
                  </Text>

                  <TextInput
                    style={[
                      styles.input,
                      focusedField === 'newPassword' && styles.inputFocused,
                    ]}
                    placeholder="Create a strong new password"
                    placeholderTextColor="#9AA99A"
                    value={newPassword}
                    onChangeText={value => {
                      setNewPassword(value);
                      if (error) setError('');
                    }}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    onFocus={() => setFocusedField('newPassword')}
                    onBlur={() => setFocusedField('')}
                  />
                </View>

                {/* Confirm Password */}
                <View style={styles.fieldContainer}>
                  <Text style={styles.label}>
                    Confirm Password<Text style={styles.asterisk}> *</Text>
                  </Text>

                  <TextInput
                    style={[
                      styles.input,
                      focusedField === 'confirmPassword' && styles.inputFocused,
                    ]}
                    placeholder="Confirm your new password"
                    placeholderTextColor="#9AA99A"
                    value={confirmPassword}
                    onChangeText={value => {
                      setConfirmPassword(value);
                      if (error) setError('');
                    }}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    onFocus={() => setFocusedField('confirmPassword')}
                    onBlur={() => setFocusedField('')}
                    returnKeyType="done"
                    onSubmitEditing={handleConfirmReset}
                  />
                </View>

                {/* Error message below the last field */}
                {!!error && (
                  <Text style={styles.errorText}>{error}</Text>
                )}

                {/* Update Password Button */}
                <Pressable
                  style={[
                    styles.resetButton,
                    isSubmitting && styles.buttonDisabled,
                  ]}
                  onPress={handleConfirmReset}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.resetButtonText}>
                      Update Password
                    </Text>
                  )}
                </Pressable>

                <Pressable
                  style={styles.switchModeButton}
                  onPress={() => {
                    setError('');
                    setStep('request');
                  }}
                >
                  <Text style={styles.switchModeText}>
                    Request a new reset token
                  </Text>
                </Pressable>
              </View>
            )}

            {/* Back to Login */}
            <Pressable
              style={styles.backButton}
              onPress={() => {
                Keyboard.dismiss();
                onLogin?.();
              }}
              accessibilityRole="button"
              accessibilityLabel="Back to Login"
            >
              <Text style={styles.backArrow}>← </Text>
              <Text style={styles.backText}>Back to Login</Text>
            </Pressable>

          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.ivory,
  },

  keyboardView: {
    flex: 1,
  },

  scrollView: {
    flex: 1,
  },

  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },

  content: {
    width: '100%',
    paddingHorizontal: 28,
    paddingVertical: 35,
    alignItems: 'center',
  },

  logoContainer: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.teal,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 30,
  },

  logo: {
    width: 60,
    height: 60,
  },

  heading: {
    fontSize: 29,
    fontWeight: '700',
    color: colors.forest,
    textAlign: 'center',
    marginBottom: 12,
  },

  subtitle: {
    fontSize: 14,
    lineHeight: 22,
    color: colors.textSoft,
    textAlign: 'center',
    marginBottom: 24,
    paddingHorizontal: 5,
  },

  infoBanner: {
    width: '100%',
    backgroundColor: colors.paleSage,
    borderColor: colors.mintSage,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 18,
  },

  infoBannerText: {
    color: colors.forest,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    fontWeight: '600',
  },

  form: {
    width: '100%',
  },

  fieldContainer: {
    marginBottom: 14,
  },

  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.forest,
    marginBottom: 9,
    marginLeft: 5,
  },

  asterisk: {
    color: '#D64040',
    fontWeight: '700',
  },

  input: {
    height: 54,
    width: '100%',
    backgroundColor: colors.white,
    borderWidth: 1.3,
    borderColor: colors.lightSage,
    borderRadius: 27,
    paddingHorizontal: 18,
    fontSize: 14,
    color: colors.forest,
  },

  inputFocused: {
    borderColor: colors.teal,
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

  resetButton: {
    height: 54,
    backgroundColor: colors.teal,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 14,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
  },

  buttonDisabled: {
    opacity: 0.65,
  },

  resetButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '600',
  },

  switchModeButton: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 6,
  },

  switchModeText: {
    fontSize: 13,
    color: colors.teal,
    fontWeight: '600',
  },

  backButton: {
    marginTop: 22,
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  backText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.teal,
  },

  backArrow: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.teal,
    marginRight: 4,
  },
});

