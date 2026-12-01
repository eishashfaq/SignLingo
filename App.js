import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';

import SplashScreen from './src/screens/SplashScreen';
import OnboardingScreen from './src/screens/OnboardingScreen';
import LoginScreen from './src/screens/LoginScreen';
import SignUpScreen from './src/screens/SignUpScreen';
import ForgotPasswordScreen from './src/screens/ForgotPasswordScreen';
import MainTabs from './src/navigation/MainTabs';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { ThemeProvider, useAppTheme } from './src/context/ThemeContext';

function AppContent() {
  const [screen, setScreen] = useState('splash');
  const [splashElapsed, setSplashElapsed] = useState(false);
  const { colors, isDark } = useAppTheme();
  const { isAuthenticated, isRestoring, sessionNotice } = useAuth();

  useEffect(() => {
    const timer = setTimeout(() => {
      setSplashElapsed(true);
    }, 1500);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!splashElapsed || isRestoring) {
      return;
    }

    if (isAuthenticated) {
      setScreen('home');
      return;
    }

    if (screen === 'splash' || screen === 'home') {
      setScreen(sessionNotice ? 'login' : 'onboarding');
    }
  }, [splashElapsed, isRestoring, isAuthenticated, sessionNotice, screen]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      if (typeof NavigationBar.setBackgroundColorAsync === 'function') {
        NavigationBar.setBackgroundColorAsync(colors.ivory).catch(() => {});
      }

      if (typeof NavigationBar.setButtonStyleAsync === 'function') {
        NavigationBar.setButtonStyleAsync(
          isDark ? 'light' : 'dark'
        ).catch(() => {});
      }
    }
  }, [colors, isDark]);

  let currentScreen;

  if (!splashElapsed || isRestoring) {
    currentScreen = <SplashScreen />;
  } else if (isAuthenticated) {
    currentScreen = (
      <NavigationContainer>
        <MainTabs />
      </NavigationContainer>
    );
  } else if (screen === 'onboarding') {
    currentScreen = (
      <OnboardingScreen
        onFinish={() => setScreen('login')}
      />
    );
  } else if (screen === 'signup') {
    currentScreen = (
      <SignUpScreen
        onLogin={() => setScreen('login')}
      />
    );
  } else if (screen === 'forgotPassword') {
    currentScreen = (
      <ForgotPasswordScreen
        onLogin={() => setScreen('login')}
      />
    );
  } else {
    currentScreen = (
      <LoginScreen
        onSignUp={() => setScreen('signup')}
        onForgotPassword={() => setScreen('forgotPassword')}
      />
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar
        style={isDark ? 'light' : 'dark'}
        backgroundColor={colors.ivory}
      />
      {currentScreen}
    </SafeAreaProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
