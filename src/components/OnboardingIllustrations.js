
import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants/colors';

const LOGO = require('../../assets/images/signlingo-logo-final.png');

const shadow = {
  shadowColor: colors.forest,
  shadowOpacity: 0.12,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
};

export function TalkIllustration({ width, height }) {
  const s = Math.min(width, height);
  const disc = s * 0.88;
  const fs = Math.max(12, s * 0.055);
  const sideGap = (width - s) / 2;
  const vertGap = (height - s) / 2;

  return (
    <View
      style={{ width, height, alignItems: 'center', justifyContent: 'center' }}
      accessible
      accessibilityLabel="A hand showing a sign with speech bubbles"
    >
      <View
        style={{
          width: disc,
          height: disc,
          borderRadius: disc / 2,
          backgroundColor: colors.sage,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Image
          source={LOGO}
          style={{ width: disc * 0.82, height: disc * 0.82 }}
          resizeMode="contain"
        />
      </View>

      <View
        style={[
          styles.bubble,
          shadow,
          {
            top: vertGap + s * 0.02,
            left: sideGap,
            backgroundColor: colors.white,
            paddingHorizontal: s * 0.045,
            paddingVertical: s * 0.028,
          },
        ]}
      >
        <Text style={{ fontSize: fs, fontWeight: '700', color: colors.forest }}>
          Hello
        </Text>
      </View>

      <View
        style={[
          styles.bubble,
          shadow,
          {
            bottom: vertGap + s * 0.02,
            right: sideGap,
            backgroundColor: colors.teal,
            paddingHorizontal: s * 0.045,
            paddingVertical: s * 0.028,
          },
        ]}
      >
        <Text style={{ fontSize: fs, fontWeight: '700', color: colors.ivory }}>
          Assalam o Alaikum
        </Text>
      </View>
    </View>
  );
}

export function TranslateIllustration({ width, height }) {
  const cardH = (height - 14) / 2;
  const box = Math.min(cardH * 0.55, 84);
  const fs = Math.max(12, Math.min(width * 0.042, 16));

  return (
    <View
      style={{ width, height, justifyContent: 'space-between' }}
      accessible
      accessibilityLabel="Sign to Text and Text to Sign illustrations"
    >
      <View style={[styles.card, shadow, { height: cardH }]}>
        <View style={styles.label}>
          <Text style={styles.labelText}>Sign to Text</Text>
        </View>

        <View style={styles.cardRow}>
          <View style={[styles.camBox, { width: box, height: box }]}>
            <Image
              source={LOGO}
              style={{ width: box * 0.78, height: box * 0.78 }}
              resizeMode="contain"
            />
          </View>

          <Ionicons name="arrow-forward" size={Math.round(box * 0.45)} color={colors.teal} style={styles.arrow} />

          <View style={[styles.textChip, { backgroundColor: colors.sage }]}>
            <Text style={{ fontSize: fs, fontWeight: '700', color: colors.forest }}>
              How are you?
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.card, shadow, { height: cardH }]}>
        <View style={[styles.label, { backgroundColor: colors.teal }]}>
          <Text style={[styles.labelText, { color: colors.ivory }]}>
            Text to Sign
          </Text>
        </View>

        <View style={styles.cardRow}>
          <View
            style={[
              styles.textChip,
              {
                backgroundColor: colors.white,
                borderWidth: 1.5,
                borderColor: colors.mutedSage,
              },
            ]}
          >
            <Text style={{ fontSize: fs, fontWeight: '700', color: colors.forest }}>
              Thank you
            </Text>
          </View>

          <Ionicons name="arrow-forward" size={Math.round(box * 0.45)} color={colors.teal} style={styles.arrow} />

          <View style={[styles.signTile, { width: box, height: box }]}>
            <Image
              source={LOGO}
              style={{ width: box * 0.78, height: box * 0.78 }}
              resizeMode="contain"
            />
            <View style={styles.playBadge}>
              <Ionicons name="play" size={10} color={colors.ivory} style={styles.playIcon} />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

// Third illustration: Communication without barriers
export function LearnIllustration({ width, height }) {
  const size = Math.min(width, height);
  const avatarSize = Math.min(size * 0.34, 82);
  const emojiSize = Math.max(30, avatarSize * 0.58);

  return (
    <View
      style={{
        width,
        height,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessible
      accessibilityLabel="Two people communicating through sign language and messages"
    >
      {/* Conversation bubbles */}
      <View style={styles.communicationBubbleRow}>
        <View style={[styles.messageBubble, shadow]}>
          <Text style={styles.messageText}>Hello!</Text>
        </View>

        <View style={[styles.messageBubble, styles.secondMessageBubble, shadow]}>
          <Text style={[styles.messageText, { color: colors.ivory }]}>
            Hi there!
          </Text>
        </View>
      </View>

      {/* Two people */}
      <View style={styles.peopleRow}>
        <View style={styles.personContainer}>
          <View
            style={[
              styles.personCircle,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
                backgroundColor: colors.white,
              },
            ]}
          >
            <Ionicons name="hand-left-outline" size={Math.round(emojiSize * 0.9)} color={colors.forest} />
          </View>

          <Text style={styles.personLabel}>Sign</Text>
        </View>

        <View style={styles.connectionContainer}>
          <Ionicons name="swap-horizontal" size={32} color={colors.teal} />
        </View>

        <View style={styles.personContainer}>
          <View
            style={[
              styles.personCircle,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
                backgroundColor: colors.teal,
              },
            ]}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={Math.round(emojiSize * 0.9)} color={colors.ivory} />
          </View>

          <Text style={styles.personLabel}>Understand</Text>
        </View>
      </View>

      {/* Communication message */}
      <View style={[styles.communicationFooter, shadow]}>
        <Text style={styles.communicationFooterText}>
          Together, we connect
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: 'absolute',
    borderRadius: 20,
  },

  card: {
    backgroundColor: colors.white,
    borderRadius: 22,
    padding: 12,
  },

  label: {
    alignSelf: 'flex-start',
    backgroundColor: colors.marigold,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },

  labelText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.forest,
  },

  cardRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },

  arrow: {
    color: colors.teal,
    fontWeight: '700',
    marginHorizontal: 8,
  },

  camBox: {
    borderRadius: 16,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.marigold,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ivory,
  },

  textChip: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },

  signTile: {
    borderRadius: 16,
    backgroundColor: colors.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },

  playBadge: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },


  communicationBubbleRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
    paddingHorizontal: 4,
  },

  messageBubble: {
    backgroundColor: colors.white,
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },

  secondMessageBubble: {
    backgroundColor: colors.teal,
  },

  messageText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.forest,
  },

  peopleRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  personContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  personCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },

  personLabel: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '700',
    color: colors.forest,
  },

  connectionContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 12,
  },


  communicationFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderRadius: 18,
    paddingHorizontal: 20,
    paddingVertical: 10,
    marginTop: 20,
    alignSelf: 'center',
  },

  communicationFooterText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.forest,
    textAlign: 'center',
  },
});

