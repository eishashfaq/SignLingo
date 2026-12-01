const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const babel = require('@babel/core');
const parser = require('@babel/parser');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function collectJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

function checkAllFrontendSyntax() {
  const files = [
    path.join(PROJECT_ROOT, 'App.js'),
    path.join(PROJECT_ROOT, 'index.js'),
    ...collectJsFiles(path.join(PROJECT_ROOT, 'src')),
  ];

  for (const filePath of files) {
    const code = fs.readFileSync(filePath, 'utf8');
    parser.parse(code, {
      sourceType: 'module',
      plugins: ['jsx'],
    });
  }

  return files.length;
}

function loadEsmAsCjs(relPath, mocks) {
  const absPath = path.join(PROJECT_ROOT, relPath);
  const originalLoad = Module._load;
  const cache = {};

  function compileModule(filename) {
    if (cache[filename]) {
      return cache[filename].exports;
    }

    const code = fs.readFileSync(filename, 'utf8');
    const transformed = babel.transformSync(code, {
      filename,
      plugins: ['@babel/plugin-transform-modules-commonjs'],
    });

    const mod = { exports: {} };
    cache[filename] = mod;

    const localRequire = (request) => {
      if (Object.prototype.hasOwnProperty.call(mocks, request)) {
        return mocks[request];
      }
      if (request.startsWith('.')) {
        const resolved = path.resolve(path.dirname(filename), request);
        const withExt = resolved.endsWith('.js') ? resolved : `${resolved}.js`;
        if (fs.existsSync(withExt)) {
          return compileModule(withExt);
        }
      }
      return originalLoad(request, mod, false);
    };

    const fn = new Function(
      'exports',
      'require',
      'module',
      '__filename',
      '__dirname',
      transformed.code
    );
    fn(mod.exports, localRequire, mod, filename, path.dirname(filename));
    return mod.exports;
  }

  return compileModule(absPath);
}

async function runIntegration() {
  const checkedCount = checkAllFrontendSyntax();
  console.log(`PASS frontend_syntax_check (${checkedCount} JS/JSX files)`);

  const baseUrl = process.env.SIGNLINGO_TEST_API_URL;
  if (!baseUrl) {
    throw new Error('SIGNLINGO_TEST_API_URL is required for integration tests.');
  }
  process.env.EXPO_PUBLIC_API_BASE_URL = baseUrl;
  global.__DEV__ = true;

  const secureStoreMap = new Map();
  const secureStoreMock = {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
    async getItemAsync(key) {
      return secureStoreMap.has(key) ? secureStoreMap.get(key) : null;
    },
    async setItemAsync(key, value) {
      secureStoreMap.set(key, String(value));
    },
    async deleteItemAsync(key) {
      secureStoreMap.delete(key);
    },
  };

  const mocks = {
    'expo-secure-store': secureStoreMock,
    'expo-file-system': { File: class MockFile {} },
    'expo/fetch': { fetch: global.fetch },
  };

  const api = loadEsmAsCjs('src/services/api.js', mocks);
  const authStorage = loadEsmAsCjs('src/services/authStorage.js', mocks);
  const passwordValidation = loadEsmAsCjs('src/utils/passwordValidation.js', mocks);
  const formatters = loadEsmAsCjs('src/utils/formatters.js', mocks);

  assert.equal(passwordValidation.validatePasswordStrength('weak'), 'Password must contain at least 8 characters.');
  assert.equal(passwordValidation.validatePasswordStrength('StrongPass1!'), '');
  assert.equal(formatters.formatEventTypeLabel('isolated_asl_recognition'), 'Sign to Text');
  assert.equal(formatters.formatEventTypeLabel('text_to_sign'), 'Text to Sign');
  console.log('PASS frontend_utilities');

  // Health, recognition status, translation status
  const health = await api.checkBackendHealth();
  assert.equal(health.status, 'healthy');
  const recStatus = await api.getRecognitionStatus();
  assert.equal(recStatus.service, 'Sign Recognition');
  const transStatus = await api.getTranslationStatus();
  assert.equal(transStatus.service, 'SignLingo Translation');
  console.log('PASS public_status_endpoints');

  let expiredCallbackCount = 0;
  api.configureAuthSessionHandlers({
    onSessionExpired: () => {
      expiredCallbackCount += 1;
    },
  });

  // Register + SecureStore persistence + profile retrieval/update
  const email = `frontend-${Date.now()}@example.com`;
  const password = 'StrongPass1!';
  await api.registerUser({
    fullName: 'Frontend Tester',
    email,
    password,
  });

  let stored = await authStorage.getStoredTokens();
  assert.ok(stored.accessToken);
  assert.ok(stored.refreshToken);
  console.log('PASS register_stores_tokens_in_secure_store');

  const profile = await api.getMyProfile();
  assert.equal(profile.email, email);
  assert.equal(profile.display_name, 'Frontend Tester');

  const updatedProfile = await api.updateMyProfile({
    displayName: 'Front Display',
    phone: '+1 555 0199',
  });
  assert.equal(updatedProfile.display_name, 'Front Display');
  assert.equal(updatedProfile.phone, '+1 555 0199');
  console.log('PASS profile_get_and_update');

  // Favorites integration
  const fav = await api.createFavorite('Hello');
  assert.equal(fav.sign_label, 'Hello');
  const favList = await api.getFavorites();
  assert.equal(favList.total, 1);
  assert.equal(favList.items[0].id, fav.id);
  await api.deleteFavorite(fav.id);
  const favAfterDelete = await api.getFavorites();
  assert.equal(favAfterDelete.total, 0);
  console.log('PASS favorites_crud_integration');

  // History integration (Sign to Text + Text to Sign + delete + clear)
  const h1 = await api.createHistory({
    eventType: 'isolated_asl_recognition',
    resultLabel: 'Hello',
    confidence: 0.94,
    metadata: { source: 'frontend_test' },
  });
  const h2 = await api.createHistory({
    eventType: 'text_to_sign',
    resultLabel: 'Water',
  });
  const filtered = await api.getHistory({ eventType: 'text_to_sign' });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].id, h2.id);

  await api.deleteHistoryItem(h1.id);
  const afterSingleDelete = await api.getHistory();
  assert.equal(afterSingleDelete.total, 1);
  const cleared = await api.clearHistory();
  assert.equal(cleared.deleted, 1);
  console.log('PASS history_crud_and_filter_integration');

  // Single-flight token refresh on expired/invalid access token
  await authStorage.setStoredTokens({
    accessToken: 'invalid-expired-access-token',
    refreshToken: stored.refreshToken,
  });
  const [p1, p2] = await Promise.all([api.getMyProfile(), api.getFavorites()]);
  assert.equal(p1.email, email);
  assert.equal(p2.total, 0);
  const rotatedStored = await authStorage.getStoredTokens();
  assert.notEqual(rotatedStored.refreshToken, stored.refreshToken);
  console.log('PASS single_flight_refresh_on_concurrent_401');

  // Logout clears SecureStore and revokes refresh token
  await api.logoutSession();
  stored = await authStorage.getStoredTokens();
  assert.equal(stored.accessToken, null);
  assert.equal(stored.refreshToken, null);

  // Login again, test change-password, logout-all, forgot-password (503 when unconfigured), and deactivation
  await api.loginUser({ email, password });
  const newPassword = 'NewStrongPass2!';
  await api.changePassword({ currentPassword: password, newPassword });
  await authStorage.clearStoredTokens();

  await assert.rejects(
    () => api.loginUser({ email, password }),
    (err) => err.status === 401
  );
  await api.loginUser({ email, password: newPassword });

  await api.logoutAllSessions();
  stored = await authStorage.getStoredTokens();
  assert.equal(stored.accessToken, null);

  await assert.rejects(
    () => api.requestPasswordReset(email),
    (err) => err.status === 503 && err.code === 'email_provider_not_configured'
  );
  console.log('PASS change_password_logout_all_and_forgot_password_503');

  // Deactivate account and verify expired handler fires on invalid refresh
  await api.loginUser({ email, password: newPassword });
  await api.deactivateMyAccount();
  await assert.rejects(
    () => api.loginUser({ email, password: newPassword }),
    (err) => err.status === 401
  );

  await authStorage.setStoredTokens({
    accessToken: 'expired-token',
    refreshToken: 'invalid-refresh-token-at-least-16-chars',
  });
  await assert.rejects(
    () => api.getMyProfile(),
    (err) => err.status === 401
  );
  assert.equal(expiredCallbackCount, 1);
  console.log('PASS account_deactivation_and_session_expiry_handling');
}

runIntegration().catch((err) => {
  console.error(err);
  process.exit(1);
});
