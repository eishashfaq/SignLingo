
import React, { useRef, useState } from 'react';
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

import Svg, { Path, Circle } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../constants/colors';
import { useAuth } from '../context/AuthContext';
import { validatePasswordStrength } from '../utils/passwordValidation';

// Password visibility icon
function EyeIcon({ visible }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      {visible ? (
        <>
          <Path
            d="M2 12C3.8 8.1 7.4 5.5 12 5.5C16.6 5.5 20.2 8.1 22 12C20.2 15.9 16.6 18.5 12 18.5C7.4 18.5 3.8 15.9 2 12Z"
            stroke={colors.forest}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx="12"
            cy="12"
            r="3"
            stroke={colors.forest}
            strokeWidth={1.8}
          />
        </>
      ) : (
        <>
          <Path
            d="M3 3L21 21"
            stroke={colors.forest}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <Path
            d="M10.6 5.6C11.05 5.53 11.52 5.5 12 5.5C16.6 5.5 20.2 8.1 22 12C21.25 13.65 20.2 15.05 18.9 16.1M6.2 6.9C4.35 8.1 2.9 9.85 2 12C3.8 15.9 7.4 18.5 12 18.5C13.3 18.5 14.5 18.25 15.6 17.8"
            stroke={colors.forest}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M9.9 9.9C9.35 11.05 9.55 12.45 10.45 13.35C11.35 14.25 12.75 14.45 13.9 13.9"
            stroke={colors.forest}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        </>
      )}
    </Svg>
  );
}

export default function SignUpScreen({ onLogin }) {
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [focusedField, setFocusedField] = useState('');
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const scrollViewRef = useRef(null);
  const nameInputRef = useRef(null);
  const emailInputRef = useRef(null);
  const passwordInputRef = useRef(null);
  const confirmPasswordInputRef = useRef(null);

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  const validateForm = () => {
    const newErrors = {};

    if (!fullName.trim()) {
      newErrors.fullName = 'Full name is required.';
    }

    if (!email.trim()) {
      newErrors.email = 'Email address is required.';
    } else if (!emailPattern.test(email.trim())) {
      newErrors.email = 'Please enter a valid email address.';
    }

    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      newErrors.password = passwordError;
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(newErrors);

    return Object.keys(newErrors).length === 0;
  };

  const handleSignUp = async () => {
    Keyboard.dismiss();
    setSubmitError('');

    if (!validateForm() || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    try {
      await signUp({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
      Alert.alert(
        'Account created',
        'Your account was created successfully. Please log in to continue.',
        [{ text: 'OK', onPress: () => onLogin && onLogin() }]
      );
    } catch (error) {
      setSubmitError(
        error?.message || 'Unable to create your account right now.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNameChange = value => {
    setFullName(value);
    if (submitError) setSubmitError('');

    if (errors.fullName) {
      setErrors(previous => ({
        ...previous,
        fullName: '',
      }));
    }
  };

  const handleEmailChange = value => {
    setEmail(value);
    if (submitError) setSubmitError('');

    if (errors.email) {
      setErrors(previous => ({
        ...previous,
        email: '',
      }));
    }
  };

  const handlePasswordChange = value => {
    setPassword(value);
    if (submitError) setSubmitError('');

    if (errors.password || errors.confirmPassword) {
      setErrors(previous => ({
        ...previous,
        password: '',
        confirmPassword: '',
      }));
    }
  };

  const handleConfirmPasswordChange = value => {
    setConfirmPassword(value);
    if (submitError) setSubmitError('');

    if (errors.confirmPassword) {
      setErrors(previous => ({
        ...previous,
        confirmPassword: '',
      }));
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
          ref={scrollViewRef}
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.container}>

            {/* Logo */}
            <View style={styles.logoContainer}>
              <Image
                source={require('../../assets/images/signlingo-logo-final.png')}
                style={styles.logo}
                resizeMode="contain"
              />
            </View>

            {/* Heading */}
            <Text style={styles.heading}>Create Account</Text>

            <Text style={styles.subtitle}>
              Join SignLingo and start your sign language journey.
            </Text>

            {!!submitError && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{submitError}</Text>
              </View>
            )}

            {/* Form */}
            <View style={styles.form}>

              {/* Full Name */}
              <View style={styles.fieldContainer}>
                <Text style={styles.label}>
                  Full Name<Text style={styles.asterisk}> *</Text>
                </Text>

                <TextInput
                  ref={nameInputRef}
                  style={[
                    styles.input,
                    focusedField === 'fullName' && styles.inputFocused,
                    errors.fullName && styles.inputError,
                  ]}
                  placeholder="Enter your full name"
                  placeholderTextColor="#9AA99A"
                  value={fullName}
                  onChangeText={handleNameChange}
                  autoCapitalize="words"
                  autoCorrect={false}
                  selectionColor={colors.forest}
                  cursorColor={colors.forest}
                  onFocus={() => setFocusedField('fullName')}
                  onBlur={() => setFocusedField('')}
                  returnKeyType="next"
                  onSubmitEditing={() => emailInputRef.current?.focus()}
                />

                {!!errors.fullName && (
                  <Text style={styles.errorText}>{errors.fullName}</Text>
                )}
              </View>

              {/* Email */}
              <View style={styles.fieldContainer}>
                <Text style={styles.label}>
                  Email Address<Text style={styles.asterisk}> *</Text>
                </Text>

                <TextInput
                  ref={emailInputRef}
                  style={[
                    styles.input,
                    focusedField === 'email' && styles.inputFocused,
                    errors.email && styles.inputError,
                  ]}
                  placeholder="Enter your email address"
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
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                />

                {!!errors.email && (
                  <Text style={styles.errorText}>{errors.email}</Text>
                )}
              </View>

              {/* Password */}
              <View style={styles.fieldContainer}>
                <Text style={styles.label}>
                  Password<Text style={styles.asterisk}> *</Text>
                </Text>

                <View
                  style={[
                    styles.passwordContainer,
                    focusedField === 'password' && styles.inputFocused,
                    errors.password && styles.inputError,
                  ]}
                >
                  <TextInput
                    ref={passwordInputRef}
                    style={styles.passwordInput}
                    placeholder="Create a password"
                    placeholderTextColor="#9AA99A"
                    value={password}
                    onChangeText={handlePasswordChange}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField('')}
                    returnKeyType="next"
                    onSubmitEditing={() =>
                      confirmPasswordInputRef.current?.focus()
                    }
                  />

                  <Pressable
                    style={styles.eyeButton}
                    onPress={() =>
                      setShowPassword(previous => !previous)
                    }
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                  >
                    <EyeIcon visible={showPassword} />
                  </Pressable>
                </View>

                {!!errors.password && (
                  <Text style={styles.errorText}>{errors.password}</Text>
                )}
              </View>

              {/* Confirm Password */}
              <View style={styles.fieldContainer}>
                <Text style={styles.label}>
                  Confirm Password<Text style={styles.asterisk}> *</Text>
                </Text>

                <View
                  style={[
                    styles.passwordContainer,
                    focusedField === 'confirmPassword' && styles.inputFocused,
                    errors.confirmPassword && styles.inputError,
                  ]}
                >
                  <TextInput
                    ref={confirmPasswordInputRef}
                    style={styles.passwordInput}
                    placeholder="Confirm your password"
                    placeholderTextColor="#9AA99A"
                    value={confirmPassword}
                    onChangeText={handleConfirmPasswordChange}
                    secureTextEntry={!showConfirmPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    onFocus={() => setFocusedField('confirmPassword')}
                    onBlur={() => setFocusedField('')}
                    returnKeyType="done"
                    onSubmitEditing={handleSignUp}
                  />

                  <Pressable
                    style={styles.eyeButton}
                    onPress={() =>
                      setShowConfirmPassword(previous => !previous)
                    }
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                  >
                    <EyeIcon visible={showConfirmPassword} />
                  </Pressable>
                </View>

                {!!errors.confirmPassword && (
                  <Text style={styles.errorText}>
                    {errors.confirmPassword}
                  </Text>
                )}
              </View>

              {/* Sign Up Button */}
              <Pressable
                style={[
                  styles.signupButton,
                  isSubmitting && styles.signupButtonDisabled,
                ]}
                onPress={handleSignUp}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.signupButtonText}>Create Account</Text>
                )}
              </Pressable>
            </View>

            {/* Login Link */}
            <View style={styles.loginContainer}>
              <Text style={styles.loginText}>
                Already have an account?{' '}
              </Text>

              <Pressable onPress={onLogin}>
                <Text style={styles.loginLink}>Log In</Text>
              </Pressable>
            </View>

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
  },

  container: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: 28,
    paddingTop: 24,
    paddingBottom: 28,
  },

  logoContainer: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.teal,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    marginBottom: 22,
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
    marginBottom: 10,
  },

  subtitle: {
    fontSize: 14,
    lineHeight: 22,
    color: colors.textSoft,
    textAlign: 'center',
    marginBottom: 27,
    paddingHorizontal: 5,
  },

  form: {
    width: '100%',
  },

  fieldContainer: {
    marginBottom: 17,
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

  passwordContainer: {
    height: 54,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1.3,
    borderColor: colors.lightSage,
    borderRadius: 27,
    paddingLeft: 18,
    paddingRight: 10,
  },

  passwordInput: {
    flex: 1,
    height: '100%',
    fontSize: 14,
    color: colors.forest,
    paddingVertical: 0,
  },

  eyeButton: {
    width: 44,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },

  errorText: {
    color: '#D64040',
    fontSize: 12,
    marginTop: 7,
    marginLeft: 8,
  },

  signupButton: {
    height: 54,
    backgroundColor: colors.teal,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
  },

  signupButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '600',
  },

  signupButtonDisabled: {
    opacity: 0.65,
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
    lineHeight: 18,
    textAlign: 'center',
    fontWeight: '600',
  },

  loginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 25,
    flexWrap: 'wrap',
  },

  loginText: {
    fontSize: 14,
    color: colors.textSoft,
  },

  loginLink: {
    fontSize: 14,
    color: colors.teal,
    fontWeight: '700',
  },
});
