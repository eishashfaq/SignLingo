import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Image,
} from 'react-native';

export default function SplashScreen() {
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#173F3B" />

      <View style={styles.content}>
        <Image
          source={require('../../assets/images/signlingo-logo-final.png')}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="SignLingo hand sign logo"
        />

        <Text style={styles.appName}>SignLingo</Text>
        <Text style={styles.tagline}>Sign. Speak. Learn.</Text>
        <Text style={styles.description}>
          {'"Let\u2019s break communication barriers for those who wish to speak but cannot."'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#173F3B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 25,
  },
  logo: {
    width: 115,
    height: 115,
    marginBottom: 18,
  },
  appName: {
    fontSize: 34,
    fontWeight: 'bold',
    color: '#F8F6EF',
    letterSpacing: 0.5,
  },
  tagline: {
    fontSize: 15,
    color: '#F8F6EF',
    marginTop: 8,
    letterSpacing: 0.5,
  },
  description: {
    fontSize: 12,
    color: '#F8F6EF',
    marginTop: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
});
