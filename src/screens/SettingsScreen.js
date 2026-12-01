
import React, { useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';

import {
  SCREEN_HORIZONTAL_MARGIN,
  getTabBarContentPadding,
} from '../constants/layout';

export default function SettingsScreen({ navigation }) {
  const {
    colors,
    themeMode,
    setThemeMode,
  } = useAppTheme();

  const { signOut } = useAuth();

  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();

  const [notifications, setNotifications] = useState(true);
  const [sound, setSound] = useState(true);
  const [privateHistory, setPrivateHistory] = useState(false);

  const [isSigningOut, setIsSigningOut] = useState(false);

  const isDark = themeMode === 'dark';

  const styles = createStyles(colors);

  const handleLogout = async () => {
    if (isSigningOut) return;

    setIsSigningOut(true);

    try {
      await signOut();
    } catch (error) {
      Alert.alert(
        'Log Out Failed',
        error?.message || 'Unable to log out.'
      );
    } finally {
      setIsSigningOut(false);
    }
  };

  const SettingRow = ({
    icon,
    title,
    description,
    right,
  }) => (
    <View style={styles.settingRow}>
      <View style={styles.rowIcon}>
        <Ionicons
          name={icon}
          size={21}
          color={colors.deepTeal}
        />
      </View>

      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>
          {title}
        </Text>

        {description ? (
          <Text style={styles.rowDescription}>
            {description}
          </Text>
        ) : null}
      </View>

      {right}
    </View>
  );

  const ToggleRow = ({
    icon,
    title,
    description,
    value,
    onValueChange,
  }) => (
    <SettingRow
      icon={icon}
      title={title}
      description={description}
      right={
        <Switch
          value={value}
          onValueChange={onValueChange}
          trackColor={{
            false: isDark ? '#FFFFFF' : colors.mutedSage,
            true: colors.deepTeal,
          }}
          thumbColor={isDark ? '#FFFFFF' : colors.white}
          ios_backgroundColor={
            isDark ? '#FFFFFF' : colors.mutedSage
          }
        />
      }
    />
  );

  return (
    <View style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: insets.top + 10,
          paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
          paddingBottom:
            getTabBarContentPadding(insets.bottom) +
            tabBarHeight,
        }}
      >
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            style={styles.backButton}
            onPress={() => navigation.goBack()}
          >
            <Ionicons
              name="arrow-back"
              size={22}
              color={colors.forest}
            />
          </Pressable>

          <Text style={styles.headerTitle}>
            Settings
          </Text>
        </View>

        {/* Subtitle */}
        <Text style={styles.subtitle}>
          Manage your SignLingo preferences
        </Text>

        {/* Preferences */}
        <Text style={styles.sectionTitle}>
          Preferences
        </Text>

        <View style={styles.settingsCard}>
          <ToggleRow
            icon="color-palette-outline"
            title="Appearance"
            description={isDark ? 'Dark Mode' : 'Bright Mode'}
            value={isDark}
            onValueChange={(value) =>
              setThemeMode(value ? 'dark' : 'bright')
            }
          />

          <View style={styles.separator} />

          <ToggleRow
            icon="notifications-outline"
            title="Notifications"
            description="Receive app notifications"
            value={notifications}
            onValueChange={setNotifications}
          />

          <View style={styles.separator} />

          <ToggleRow
            icon="volume-high-outline"
            title="Sound"
            description="Enable sound effects"
            value={sound}
            onValueChange={setSound}
          />

          <View style={styles.separator} />

          <ToggleRow
            icon="lock-closed-outline"
            title="Private History"
            description="Keep your translation history private"
            value={privateHistory}
            onValueChange={setPrivateHistory}
          />
        </View>

        {/* Log Out */}
        <Pressable
          style={[
            styles.logoutButton,
            isSigningOut && styles.disabledButton,
          ]}
          onPress={handleLogout}
          disabled={isSigningOut}
        >
          {isSigningOut ? (
            <ActivityIndicator
              size="small"
              color={colors.terracotta}
            />
          ) : (
            <>
              <Ionicons
                name="log-out-outline"
                size={20}
                color={colors.terracotta}
              />

              <Text style={styles.logoutText}>
                Log Out
              </Text>
            </>
          )}
        </Pressable>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.ivory,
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

    headerTitle: {
      fontSize: 25,
      fontWeight: '800',
      color: colors.forest,
    },

    subtitle: {
      fontSize: 13,
      color: colors.forest,
      opacity: 0.65,
      marginBottom: 20,
    },

    sectionTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.forest,
      marginBottom: 12,
      marginTop: 8,
    },

    settingsCard: {
      backgroundColor: colors.white,
      borderRadius: 18,
      paddingHorizontal: 14,
      marginBottom: 20,
    },

    settingRow: {
      minHeight: 67,
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 10,
    },

    rowIcon: {
      width: 40,
      height: 40,
      borderRadius: 13,
      backgroundColor: colors.softSage,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: 12,
    },

    rowText: {
      flex: 1,
    },

    rowTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.forest,
    },

    rowDescription: {
      fontSize: 11,
      color: colors.forest,
      opacity: 0.62,
      marginTop: 3,
    },

    separator: {
      height: 1,
      backgroundColor: colors.softSage,
      marginLeft: 52,
    },

    logoutButton: {
      minHeight: 52,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: colors.terracotta,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 9,
      marginTop: 2,
    },

    logoutText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.terracotta,
    },

    disabledButton: {
      opacity: 0.6,
    },
  });
