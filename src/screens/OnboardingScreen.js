
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  Animated,
  BackHandler,
  FlatList,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '../constants/colors';

import {
  TalkIllustration,
  TranslateIllustration,
  LearnIllustration,
} from '../components/OnboardingIllustrations';

const SLIDES = [
  {
    key: 'talk',
    title: 'Talk with your hands',
    description: 'Turn signs into text and words into signs.',
    Illustration: TalkIllustration,
  },
  {
    key: 'translate',
    title: 'Translate both ways',
    description: 'Recognize SL signs with your camera or see signs for the words you type.',
    Illustration: TranslateIllustration,
  },
  {
    key: 'learn',
    title: 'Communication without barriers',
    description: 'Connect with others through sign language and make everyday conversations easier and more inclusive.',
    Illustration: LearnIllustration,
  },
];

const LAST_INDEX = SLIDES.length - 1;

const HEADING_FONT = Platform.select({
  ios: 'Georgia',
  android: 'serif',
});

function Slide({ item, width, height }) {
  const Illustration = item.Illustration;

  const panelWidth = Math.min(width - 48, 380);
  const panelHeight = Math.min(Math.max(height * 0.32, 190), 270);

  const illustrationWidth = panelWidth - 32;
  const illustrationHeight = panelHeight - 24;

  const titleSize = width < 360 ? 23 : 26;

  return (
    <View style={{ width, flex: 1 }}>
      <View style={styles.slideContent}>
        <View
          style={[
            styles.illustrationContainer,
            {
              width: panelWidth,
              height: panelHeight,
            },
          ]}
        >
          <Illustration
            width={illustrationWidth}
            height={illustrationHeight}
          />
        </View>

        <Text
          style={[
            styles.title,
            {
              fontSize: titleSize,
              lineHeight: titleSize * 1.25,
            },
          ]}
          accessibilityRole="header"
        >
          {item.title}
        </Text>

        <Text style={styles.description}>
          {item.description}
        </Text>
      </View>
    </View>
  );
}

function PrimaryButton({ label, onPress, variant = 'teal' }) {
  const isGold = variant === 'gold';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: 'rgba(255,255,255,0.20)' }}
      style={({ pressed }) => [
        styles.primaryButton,
        {
          backgroundColor: isGold ? colors.marigold : colors.teal,
        },
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.primaryLabel,
          {
            color: isGold ? colors.forest : colors.ivory,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export default function OnboardingScreen({ onFinish }) {
  const { width, height } = useWindowDimensions();

  const listRef = useRef(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const indexRef = useRef(0);

  const [index, setIndex] = useState(0);

  useEffect(() => {
    const id = scrollX.addListener(({ value }) => {
      const next = Math.round(value / width);

      if (
        next !== indexRef.current &&
        next >= 0 &&
        next <= LAST_INDEX
      ) {
        indexRef.current = next;
        setIndex(next);
      }
    });

    return () => scrollX.removeListener(id);
  }, [scrollX, width]);

  const goTo = useCallback((target) => {
    if (listRef.current) {
      listRef.current.scrollToIndex({
        index: target,
        animated: true,
      });
    }
  }, []);

  const finish = useCallback(() => {
    if (onFinish) {
      onFinish();
    }
  }, [onFinish]);

  const handleNext = () => {
    if (indexRef.current < LAST_INDEX) {
      goTo(indexRef.current + 1);
    } else {
      finish();
    }
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (indexRef.current > 0) {
          goTo(indexRef.current - 1);
          return true;
        }

        return false;
      }
    );

    return () => subscription.remove();
  }, [goTo]);

  const isLast = index === LAST_INDEX;

  return (
    <SafeAreaView
      style={styles.safe}
      edges={['top', 'bottom']}
    >
      <StatusBar
        barStyle="dark-content"
        backgroundColor={colors.ivory}
      />

      <View style={styles.topBar}>
        {index === 0 ? (
          <Pressable
            onPress={finish}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
            hitSlop={12}
            style={({ pressed }) => [
              styles.skip,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        ) : (
          <View style={styles.skip} />
        )}

        <View
          style={styles.counter}
          accessibilityLabel={`Step ${index + 1} of ${SLIDES.length}`}
        >
          <Text style={styles.counterText}>
            {index + 1} / {SLIDES.length}
          </Text>
        </View>
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => (
          <Slide
            item={item}
            width={width}
            height={height}
          />
        )}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({
          length: width,
          offset: width * i,
          index: i,
        })}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: false }
        )}
        scrollEventThrottle={16}
        style={styles.list}
      />

      <View style={styles.dots}>
        {SLIDES.map((slide, i) => {
          const range = [
            (i - 1) * width,
            i * width,
            (i + 1) * width,
          ];

          const dotWidth = scrollX.interpolate({
            inputRange: range,
            outputRange: [8, 28, 8],
            extrapolate: 'clamp',
          });

          const dotColor = scrollX.interpolate({
            inputRange: range,
            outputRange: [
              colors.mutedSage,
              colors.teal,
              colors.mutedSage,
            ],
            extrapolate: 'clamp',
          });

          return (
            <Animated.View
              key={slide.key}
              style={[
                styles.dot,
                {
                  width: dotWidth,
                  backgroundColor: dotColor,
                },
              ]}
            />
          );
        })}
      </View>

      <View style={styles.buttonArea}>
        <PrimaryButton
          label={isLast ? 'Get Started' : 'Next'}
          variant={isLast ? 'gold' : 'teal'}
          onPress={handleNext}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.ivory,
  },

  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 8,
    minHeight: 48,
  },

  skip: {
    minWidth: 64,
    paddingVertical: 8,
  },

  skipText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.teal,
  },

  counter: {
    backgroundColor: colors.sage,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },

  counterText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.forest,
  },

  list: {
    flex: 1,
  },

  slideContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingHorizontal: 24,
    paddingTop: 16,
  },

  illustrationContainer: {
    backgroundColor: colors.sage,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },

  title: {
    fontFamily: HEADING_FONT,
    fontWeight: '700',
    color: colors.forest,
    textAlign: 'center',
    marginTop: 22,
  },

  description: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSoft,
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 330,
  },

  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 10,
  },

  dot: {
    height: 8,
    borderRadius: 4,
    marginHorizontal: 4,
  },

  buttonArea: {
    paddingHorizontal: 24,
    paddingTop: 4,
    paddingBottom: 12,
  },

  primaryButton: {
    width: '100%',
    height: 56,
    borderRadius: 30,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },

  primaryLabel: {
    fontSize: 16,
    fontWeight: '700',
  },

  pressed: {
    opacity: 0.8,
  },
});
