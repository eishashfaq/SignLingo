const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const babel = require('@babel/core');

const PROJECT_ROOT = path.resolve(__dirname, '..');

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

function jsonResponse(status, payload) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async text() {
      return JSON.stringify(payload);
    },
  };
}

async function main() {
  process.env.EXPO_PUBLIC_API_ENV = 'device';
  process.env.EXPO_PUBLIC_MAIN_API_BASE_URL = 'http://localhost:8000';
  delete process.env.EXPO_PUBLIC_AUTH_API_BASE_URL;
  delete process.env.EXPO_PUBLIC_API_BASE_URL;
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

  const requests = [];
  let handler = null;

  async function fakeFetch(url, options) {
    requests.push({ url, options });
    return handler(url, options, requests.length);
  }

  // api.js uses the global fetch for JSON requests (including token refresh)
  // and expo/fetch for the multipart upload.
  global.fetch = fakeFetch;

  const mocks = {
    'expo-secure-store': secureStoreMock,
    'expo-file-system': { File: class MockFile {} },
    'expo/fetch': { fetch: fakeFetch },
  };

  const api = loadEsmAsCjs('src/services/api.js', mocks);
  const authStorage = loadEsmAsCjs('src/services/authStorage.js', mocks);

  // 1. A valid access token is sent as a bearer header on the multipart upload.
  requests.length = 0;
  handler = async (url) => {
    assert.ok(url.endsWith('/recognition/predict'));
    return jsonResponse(200, { success: true, prediction: { word: 'hello' } });
  };

  await authStorage.setStoredTokens({
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
  });

  const success = await api.recognizeSign('file:///clip.mp4');
  assert.equal(success.success, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer access-1');
  assert.equal(requests[0].options.headers['Content-Type'], undefined);
  assert.ok(requests[0].options.body instanceof FormData);
  assert.ok(requests[0].options.body.has('file'));
  console.log('PASS recognition_sends_bearer_token_without_manual_content_type');

  // 2. A 401 on the first attempt refreshes once and retries with the new token.
  requests.length = 0;
  let recognitionAttempts = 0;
  let refreshAttempts = 0;

  handler = async (url) => {
    if (url.endsWith('/auth/refresh')) {
      refreshAttempts += 1;
      return jsonResponse(200, {
        access_token: 'access-2',
        refresh_token: 'refresh-2',
      });
    }

    if (url.endsWith('/recognition/predict')) {
      recognitionAttempts += 1;

      if (recognitionAttempts === 1) {
        return jsonResponse(401, {
          detail: {
            code: 'invalid_access_token',
            message: 'Invalid or expired access token.',
          },
        });
      }

      return jsonResponse(200, { success: true });
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  await authStorage.setStoredTokens({
    accessToken: 'expired-access',
    refreshToken: 'refresh-1',
  });

  const retried = await api.recognizeSign('file:///clip.mp4');
  assert.equal(retried.success, true);
  assert.equal(recognitionAttempts, 2);
  assert.equal(refreshAttempts, 1);

  const recognitionCalls = requests.filter((request) =>
    request.url.endsWith('/recognition/predict')
  );
  assert.equal(
    recognitionCalls[1].options.headers.Authorization,
    'Bearer access-2'
  );

  const refreshedTokens = await authStorage.getStoredTokens();
  assert.equal(refreshedTokens.accessToken, 'access-2');
  assert.equal(refreshedTokens.refreshToken, 'refresh-2');
  console.log('PASS recognition_refreshes_and_retries_once');

  // 3. A repeated 401 is surfaced after exactly one retry.
  requests.length = 0;
  recognitionAttempts = 0;
  refreshAttempts = 0;

  handler = async (url) => {
    if (url.endsWith('/auth/refresh')) {
      refreshAttempts += 1;
      return jsonResponse(200, {
        access_token: `access-${refreshAttempts + 1}`,
        refresh_token: `refresh-${refreshAttempts + 1}`,
      });
    }

    if (url.endsWith('/recognition/predict')) {
      recognitionAttempts += 1;
      return jsonResponse(401, {
        detail: {
          code: 'invalid_access_token',
          message: 'Invalid or expired access token.',
        },
      });
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  await authStorage.setStoredTokens({
    accessToken: 'expired-access',
    refreshToken: 'refresh-1',
  });

  await assert.rejects(
    () => api.recognizeSign('file:///clip.mp4'),
    (error) =>
      error instanceof api.ApiError &&
      error.status === 401 &&
      error.code === 'invalid_access_token'
  );
  assert.equal(recognitionAttempts, 2);
  assert.equal(refreshAttempts, 1);
  console.log('PASS recognition_does_not_retry_after_second_401');

  // 4. Missing access and refresh tokens fail before any network request.
  requests.length = 0;
  handler = async () => {
    throw new Error('No network request expected without stored tokens.');
  };

  await authStorage.clearStoredTokens();

  await assert.rejects(
    () => api.recognizeSign('file:///clip.mp4'),
    (error) =>
      error instanceof api.ApiError &&
      error.status === 401 &&
      error.code === 'missing_refresh_token'
  );
  assert.equal(requests.length, 0);
  console.log('PASS recognition_requires_authentication');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
