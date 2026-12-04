
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';

import {
  buildAuthApiUrl,
  buildMainApiUrl,
  isAuthEndpoint,
} from '../config/apiConfig';

import {
  clearStoredTokens,
  getStoredTokens,
  setStoredTokens,
} from './authStorage';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'request_failed', data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

let sessionExpiredHandler = null;
let refreshPromise = null;

export function configureAuthSessionHandlers({ onSessionExpired } = {}) {
  sessionExpiredHandler =
    typeof onSessionExpired === 'function' ? onSessionExpired : null;
}

// Routing is centralized here: /auth/* and /users/me -> Auth API, all else -> Main API.

function getRequestUrl(endpoint, apiType = 'main') {
  return apiType === 'auth'
    ? buildAuthApiUrl(endpoint)
    : buildMainApiUrl(endpoint);
}

async function parseJsonSafe(response) {
  if (response.status === 204) {
    return null;
  }

  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractErrorInfo(payload, fallbackStatus) {
  if (!payload || typeof payload !== 'object') {
    return {
      code: 'request_failed',
      message: `Request failed with status ${fallbackStatus}.`,
    };
  }

  const detail = payload.detail;

  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    return {
      code: detail.code || 'request_failed',
      message:
        detail.message || `Request failed with status ${fallbackStatus}.`,
    };
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0];
    const msg =
      typeof first?.msg === 'string'
        ? first.msg.replace(/^Value error,\s*/i, '')
        : `Validation failed (${fallbackStatus}).`;

    return {
      code: 'validation_error',
      message: msg,
    };
  }

  if (typeof detail === 'string' && detail.trim()) {
    return {
      code: 'request_failed',
      message: detail,
    };
  }

  if (typeof payload.message === 'string' && payload.message.trim()) {
    return {
      code: payload.code || 'request_failed',
      message: payload.message,
    };
  }

  return {
    code: 'request_failed',
    message: `Request failed with status ${fallbackStatus}.`,
  };
}

async function publicRequest(
  endpoint,
  { method = 'GET', body, headers } = {},
  apiType
) {
  const destination = apiType || (isAuthEndpoint(endpoint) ? 'auth' : 'main');

  let response;

  try {
    const requestHeaders = {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    };

    response = await fetch(getRequestUrl(endpoint, destination), {
      method,
      headers: requestHeaders,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(
      'Unable to reach the SignLingo server. Check your connection and API URL.',
      { status: 0, code: 'network_error' }
    );
  }

  const data = await parseJsonSafe(response);

  if (!response.ok) {
    const { code, message } = extractErrorInfo(data, response.status);

    throw new ApiError(message, {
      status: response.status,
      code,
      data,
    });
  }

  return data;
}

// Token refresh always uses the authentication backend.
export async function refreshAccessToken() {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    const { refreshToken } = await getStoredTokens();

    if (!refreshToken) {
      throw new ApiError('Your session has expired. Please log in again.', {
        status: 401,
        code: 'missing_refresh_token',
      });
    }

    try {
      const tokens = await publicRequest(
        '/auth/refresh',
        {
          method: 'POST',
          body: { refresh_token: refreshToken },
        },
        'auth'
      );

      await setStoredTokens({
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
      });

      return tokens.access_token;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await clearStoredTokens();

        if (sessionExpiredHandler) {
          sessionExpiredHandler(
            'Your session has expired. Please log in again.'
          );
        }
      }

      throw error;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

// Protected requests stay on their original backend after token refresh.
async function authorizedRequest(
  endpoint,
  { method = 'GET', body, headers, retryOnUnauthorized = true } = {}
) {
  const destination = isAuthEndpoint(endpoint) ? 'auth' : 'main';

  let { accessToken } = await getStoredTokens();

  if (!accessToken) {
    accessToken = await refreshAccessToken();
  }

  try {
    return await publicRequest(
      endpoint,
      {
        method,
        body,
        headers: {
          ...headers,
          Authorization: `Bearer ${accessToken}`,
        },
      },
      destination
    );
  } catch (error) {
    if (
      retryOnUnauthorized &&
      error instanceof ApiError &&
      error.status === 401
    ) {
      const nextAccessToken = await refreshAccessToken();

      return publicRequest(
        endpoint,
        {
          method,
          body,
          headers: {
            ...headers,
            Authorization: `Bearer ${nextAccessToken}`,
          },
        },
        destination
      );
    }

    throw error;
  }
}

// Main backend health and service status
export async function checkBackendHealth() {
  return publicRequest('/health', {}, 'main');
}

export async function getRecognitionStatus() {
  return publicRequest('/recognition/status', {}, 'main');
}

export async function getTranslationStatus() {
  return publicRequest('/translation/status', {}, 'main');
}

// Authentication APIs - Auth backend
export async function registerUser({
  fullName,
  email,
  password,
  phone = null,
  displayName = null,
}) {
  const payload = {
    full_name: fullName,
    email,
    password,
    ...(phone ? { phone } : {}),
    ...(displayName ? { display_name: displayName } : {}),
  };

  const tokens = await publicRequest(
    '/auth/register',
    {
      method: 'POST',
      body: payload,
    },
    'auth'
  );

  await setStoredTokens({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
  });

  return tokens;
}

export async function loginUser({ email, password }) {
  const tokens = await publicRequest(
    '/auth/login',
    {
      method: 'POST',
      body: { email, password },
    },
    'auth'
  );

  await setStoredTokens({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
  });

  return tokens;
}

export async function logoutSession() {
  const { refreshToken } = await getStoredTokens();

  try {
    if (refreshToken) {
      await authorizedRequest('/auth/logout', {
        method: 'POST',
        body: { refresh_token: refreshToken },
      });
    }
  } finally {
    await clearStoredTokens();
  }
}

export async function logoutAllSessions() {
  try {
    await authorizedRequest('/auth/logout-all', {
      method: 'POST',
    });
  } finally {
    await clearStoredTokens();
  }
}

export async function changePassword({ currentPassword, newPassword }) {
  await authorizedRequest('/auth/change-password', {
    method: 'POST',
    body: {
      current_password: currentPassword,
      new_password: newPassword,
    },
  });
}

export async function requestPasswordReset(email) {
  return publicRequest(
    '/auth/forgot-password',
    {
      method: 'POST',
      body: { email },
    },
    'auth'
  );
}

export async function verifyResetToken(token) {
  return publicRequest(
    '/auth/verify-reset-token',
    {
      method: 'POST',
      body: { token },
    },
    'auth'
  );
}

export async function confirmPasswordReset({ token, newPassword }) {
  return publicRequest(
    '/auth/reset-password',
    {
      method: 'POST',
      body: {
        token,
        new_password: newPassword,
      },
    },
    'auth'
  );
}

// User Profile APIs - Auth backend
export async function getMyProfile() {
  return authorizedRequest('/users/me');
}

export async function updateMyProfile({ fullName, displayName, phone }) {
  const body = {};

  if (fullName !== undefined) body.full_name = fullName;
  if (displayName !== undefined) body.display_name = displayName;
  if (phone !== undefined) body.phone = phone;

  return authorizedRequest('/users/me', {
    method: 'PUT',
    body,
  });
}

export async function deactivateMyAccount() {
  await authorizedRequest('/users/me', {
    method: 'DELETE',
  });

  await clearStoredTokens();
}

// Favorites APIs - Main backend
export async function getFavorites({ offset = 0, limit = 100 } = {}) {
  return authorizedRequest(`/favorites?offset=${offset}&limit=${limit}`);
}

export async function createFavorite(signLabel) {
  return authorizedRequest('/favorites', {
    method: 'POST',
    body: { sign_label: signLabel },
  });
}

export async function deleteFavorite(favoriteId) {
  return authorizedRequest(`/favorites/${favoriteId}`, {
    method: 'DELETE',
  });
}

// History APIs - Main backend
export async function getHistory({
  offset = 0,
  limit = 50,
  eventType = null,
} = {}) {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
  });

  if (eventType) {
    params.set('event_type', eventType);
  }

  return authorizedRequest(`/history?${params.toString()}`);
}

export async function createHistory({
  eventType,
  resultLabel,
  confidence = null,
  metadata = null,
}) {
  return authorizedRequest('/history', {
    method: 'POST',
    body: {
      event_type: eventType,
      result_label: resultLabel,
      ...(confidence !== null && confidence !== undefined ? { confidence } : {}),
      ...(metadata !== null && metadata !== undefined ? { metadata } : {}),
    },
  });
}

export async function deleteHistoryItem(historyId) {
  return authorizedRequest(`/history/${historyId}`, {
    method: 'DELETE',
  });
}

export async function clearHistory() {
  return authorizedRequest('/history', {
    method: 'DELETE',
  });
}

async function sendRecognitionRequest(videoFile, accessToken) {
  const formData = new FormData();
  formData.append('file', videoFile);

  let response;

  try {
    response = await expoFetch(buildMainApiUrl('/recognition/predict'), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: formData,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the SignLingo server for sign recognition. Check your connection and API URL.',
      { status: 0, code: 'network_error' }
    );
  }

  const data = await parseJsonSafe(response);

  if (!response.ok) {
    const { code, message } = extractErrorInfo(data, response.status);
    throw new ApiError(message, {
      status: response.status,
      code,
      data,
    });
  }

  return data;
}

// Upload a recorded video to the Main backend for sign recognition.
export async function recognizeSign(videoUri) {
  try {
    const videoFile = new File(videoUri);

    let { accessToken } = await getStoredTokens();

    if (!accessToken) {
      accessToken = await refreshAccessToken();
    }

    try {
      return await sendRecognitionRequest(videoFile, accessToken);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        throw error;
      }

      const nextAccessToken = await refreshAccessToken();

      // Retry at most once; a second 401 is surfaced to the caller.
      return await sendRecognitionRequest(videoFile, nextAccessToken);
    }
  } catch (error) {
    if (error instanceof ApiError) {
      console.error('SignLingo Recognition Error:', error.message);
      throw error;
    }

    console.error('SignLingo Recognition Error:', error?.message || String(error));
    throw new ApiError(
      'Unable to reach the SignLingo server for sign recognition. Check your connection and API URL.',
      { status: 0, code: 'network_error' }
    );
  }
}
