import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'signlingo.access_token';
const REFRESH_TOKEN_KEY = 'signlingo.refresh_token';

const SECURE_STORE_OPTIONS = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function getStoredTokens() {
  const [accessToken, refreshToken] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
  ]);

  return {
    accessToken: accessToken || null,
    refreshToken: refreshToken || null,
  };
}

export async function setStoredTokens({ accessToken, refreshToken }) {
  if (!accessToken || !refreshToken) {
    throw new Error('Both access and refresh tokens are required.');
  }

  await Promise.all([
    SecureStore.setItemAsync(
      ACCESS_TOKEN_KEY,
      accessToken,
      SECURE_STORE_OPTIONS
    ),
    SecureStore.setItemAsync(
      REFRESH_TOKEN_KEY,
      refreshToken,
      SECURE_STORE_OPTIONS
    ),
  ]);
}

export async function clearStoredTokens() {
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
}
