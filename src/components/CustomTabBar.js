
import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { StackActions } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Svg, {
  Defs,
  LinearGradient,
  Stop,
  Polygon,
  Rect,
} from 'react-native-svg';

import {
  COLORS,
  SCREEN_HORIZONTAL_MARGIN,
  TAB_BAR_HEIGHT,
} from '../constants/layout';

const ICONS = {
  Home: 'home-outline',
  Translate: 'swap-horizontal-outline',
  History: 'time-outline',
  Profile: 'person-outline',
};

const INNER_PADDING = 8;
const SPOTLIGHT_HEIGHT = 60;

export default function CustomTabBar({
  state,
  descriptors,
  navigation,
}) {
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [stableBottomInset, setStableBottomInset] = useState(0);

  // Update from layout event (not effect) to avoid render-loop lint rule.
  const handleContainerLayout = () => {
    if (insets.bottom > 0 && insets.bottom !== stableBottomInset) {
      setStableBottomInset(insets.bottom);
    }
  };

  // Ignore transient 0 inset reports during screen wake/resume to reduce flicker.
  const bottomInset = insets.bottom > 0 ? insets.bottom : stableBottomInset;

  const tabCount = state.routes.length;

  const barWidth =
    screenWidth - SCREEN_HORIZONTAL_MARGIN * 2;

  const tabWidth =
    (barWidth - INNER_PADDING * 2) / tabCount;

  const inputRange = state.routes.map((_, index) => index);

  const outputRange = state.routes.map(
    (_, index) => tabWidth * index
  );

  const [animatedIndex] = useState(() => new Animated.Value(state.index));

  useEffect(() => {
    Animated.timing(animatedIndex, {
      toValue: state.index,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [state.index, animatedIndex]);

  const spotlightTranslateX = animatedIndex.interpolate({
    inputRange,
    outputRange,
    extrapolate: 'clamp',
  });

  const handleTabPress = (route, index) => {
    const isFocused = state.index === index;

    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });

    if (event.defaultPrevented) {
      return;
    }

    // Always land on a tab's own root screen. This prevents stale nested screens
    // (e.g. Favorites inside History, or Settings/EditProfile inside Profile) from
    // appearing when switching/reselecting tabs.
    if (route.name === 'Profile' || route.name === 'History') {
      const rootScreen = route.name === 'Profile' ? 'ProfileMain' : 'HistoryMain';
      const nestedState = route.state;

      // If the nested stack is already on a non-root screen (e.g. Favorites),
      // pop to root explicitly. Covers the already-focused-tab case where
      // navigate() alone would not dismiss the nested screen.
      if (nestedState?.type === 'stack' && nestedState.index > 0 && nestedState.key) {
        navigation.dispatch({ ...StackActions.popToTop(), target: nestedState.key });
      }

      navigation.navigate(route.name, { screen: rootScreen });
      return;
    }

    if (!isFocused) {
      navigation.navigate(route.name, route.params);
    }
    // Re-selecting an already-focused top-level tab is a no-op (prevents remount/flicker).
  };

  const handleTabLongPress = (route) => {
    navigation.emit({
      type: 'tabLongPress',
      target: route.key,
    });
  };

  return (
    <View
      onLayout={handleContainerLayout}
      style={[
        styles.container,
        {
          height: TAB_BAR_HEIGHT + bottomInset,
          paddingBottom: bottomInset,
        },
      ]}
    >
      <View style={styles.barShadow}>
        <View style={styles.bar}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.spotlight,
              {
                width: tabWidth,
                transform: [
                  { translateX: spotlightTranslateX },
                ],
              },
            ]}
          >
            <Svg
              width={tabWidth}
              height={SPOTLIGHT_HEIGHT}
              viewBox={`0 0 ${tabWidth} ${SPOTLIGHT_HEIGHT}`}
            >
              <Defs>
                <LinearGradient
                  id="spotlightGradient"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2={SPOTLIGHT_HEIGHT}
                  gradientUnits="userSpaceOnUse"
                >
                  <Stop
                    offset="0"
                    stopColor={COLORS.marigold}
                    stopOpacity="0.5"
                  />
                  <Stop
                    offset="0.45"
                    stopColor={COLORS.marigold}
                    stopOpacity="0.22"
                  />
                  <Stop
                    offset="1"
                    stopColor={COLORS.marigold}
                    stopOpacity="0"
                  />
                </LinearGradient>
              </Defs>

              <Polygon
                points={`
                  ${tabWidth / 2 - 15},4
                  ${tabWidth / 2 + 15},4
                  ${tabWidth / 2 + 30},${SPOTLIGHT_HEIGHT}
                  ${tabWidth / 2 - 30},${SPOTLIGHT_HEIGHT}
                `}
                fill="url(#spotlightGradient)"
              />

              <Rect
                x={tabWidth / 2 - 18}
                y="0"
                width="36"
                height="4"
                rx="2"
                fill={COLORS.marigold}
              />
            </Svg>
          </Animated.View>

          <View style={styles.tabsRow}>
            {state.routes.map((route, index) => {
              const isFocused = state.index === index;

              const label =
                descriptors[route.key].options.tabBarLabel ??
                descriptors[route.key].options.title ??
                route.name;

              const activeOpacity =
                animatedIndex.interpolate({
                  inputRange,
                  outputRange: inputRange.map(
                    (position) =>
                      position === index ? 1 : 0
                  ),
                  extrapolate: 'clamp',
                });

              const inactiveOpacity =
                animatedIndex.interpolate({
                  inputRange,
                  outputRange: inputRange.map(
                    (position) =>
                      position === index ? 0 : 1
                  ),
                  extrapolate: 'clamp',
                });

              return (
                <Pressable
                  key={route.key}
                  style={[
                    styles.tab,
                    { width: tabWidth },
                  ]}
                  onPress={() =>
                    handleTabPress(route, index)
                  }
                  onLongPress={() =>
                    handleTabLongPress(route)
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`${label} tab`}
                  accessibilityState={{
                    selected: isFocused,
                  }}
                >
                  <View style={styles.iconArea}>
                    <Animated.View
                      style={[
                        styles.iconLayer,
                        { opacity: inactiveOpacity },
                      ]}
                    >
                      <Ionicons
                        name={ICONS[route.name]}
                        size={24}
                        color={COLORS.mutedSage}
                      />
                    </Animated.View>

                    <Animated.View
                      style={[
                        styles.iconLayer,
                        { opacity: activeOpacity },
                      ]}
                    >
                      <Ionicons
                        name={ICONS[route.name]}
                        size={24}
                        color={COLORS.ivory}
                      />
                    </Animated.View>
                  </View>

                  <View style={styles.labelArea}>
                    <Animated.Text
                      numberOfLines={1}
                      style={[
                        styles.label,
                        styles.inactiveLabel,
                        { opacity: inactiveOpacity },
                      ]}
                    >
                      {label}
                    </Animated.Text>

                    <Animated.Text
                      numberOfLines={1}
                      style={[
                        styles.label,
                        styles.activeLabel,
                        { opacity: activeOpacity },
                      ]}
                    >
                      {label}
                    </Animated.Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    paddingHorizontal: SCREEN_HORIZONTAL_MARGIN,
    justifyContent: 'flex-start',
    backgroundColor: 'transparent',
    borderTopWidth: 0,
    elevation: 0,
    overflow: 'visible',
    zIndex: 10,
  },

  barShadow: {
    height: TAB_BAR_HEIGHT,
    width: '100%',
    borderRadius: TAB_BAR_HEIGHT / 2,
    backgroundColor: COLORS.forest,
    shadowColor: COLORS.forest,
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: {
      width: 0,
      height: 10,
    },
    elevation: 10,
    overflow: 'visible',
  },

  bar: {
    height: TAB_BAR_HEIGHT,
    width: '100%',
    backgroundColor: COLORS.forest,
    borderRadius: TAB_BAR_HEIGHT / 2,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: INNER_PADDING,
    overflow: 'hidden',
  },

  spotlight: {
    position: 'absolute',
    top: 0,
    left: INNER_PADDING,
    height: SPOTLIGHT_HEIGHT,
    zIndex: 0,
  },

  tabsRow: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 1,
  },

  tab: {
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },

  iconArea: {
    width: 28,
    height: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },

  iconLayer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },

  labelArea: {
    height: 17,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
  },

  label: {
    position: 'absolute',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },

  inactiveLabel: {
    color: COLORS.mutedSage,
  },

  activeLabel: {
    color: COLORS.ivory,
  },
});

