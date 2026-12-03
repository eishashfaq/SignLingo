
const RAW_AUTH_API_BASE_URL = process.env.EXPO_PUBLIC_AUTH_API_BASE_URL;
const RAW_MAIN_API_BASE_URL = process.env.EXPO_PUBLIC_MAIN_API_BASE_URL;

// Legacy variable retained for local development compatibility.
const RAW_LEGACY_API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
const RAW_API_ENV = process.env.EXPO_PUBLIC_API_ENV;

const ANDROID_EMULATOR_API_BASE_URL = 'http://10.0.2.2:8000';

const SUPPORTED_API_ENVS = ['device', 'emulator', 'production'];

function readEnvValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeBaseUrl(value, variableName) {
  const normalized = readEnvValue(value).replace(/\/+$/, '');

  if (!normalized) {
    return '';
  }

  if (!/^https?:\/\//i.test(normalized)) {
    throw new Error(`${variableName} must start with http:// or https://.`);
  }

  const authorityMatch = /^https?:\/\/([^/?#]+)/i.exec(normalized);

  if (!authorityMatch || !authorityMatch[1]) {
    throw new Error(`${variableName} is missing a host.`);
  }

  if (authorityMatch[1].includes('@')) {
    throw new Error(`${variableName} must not include embedded credentials.`);
  }

  return normalized;
}

function getHostname(baseUrl) {
  const authority = /^https?:\/\/([^/?#]+)/i.exec(baseUrl)[1];
  const hostOnly = authority.includes(']')
    ? authority
    : authority.replace(/:\d+$/, '');

  return hostOnly.replace(/^\[|\]$/g, '').toLowerCase();
}

function isLocalOrPrivateHost(hostname) {
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '10.0.2.2'
  ) {
    return true;
  }

  if (/^192\.168\./.test(hostname) || /^10\./.test(hostname)) {
    return true;
  }

  const private172 = /^172\.(\d{1,3})\./.exec(hostname);

  if (private172) {
    const secondOctet = Number(private172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }

  return false;
}

function getApiEnvironment() {
  const target = readEnvValue(RAW_API_ENV).toLowerCase();

  if (target && !SUPPORTED_API_ENVS.includes(target)) {
    throw new Error(
      `EXPO_PUBLIC_API_ENV must be one of: ${SUPPORTED_API_ENVS.join(', ')}.`
    );
  }

  const isDevRuntime = typeof __DEV__ === 'undefined' ? true : __DEV__;

  return {
    target,
    isProduction: target === 'production' || (target === '' && !isDevRuntime),
  };
}

function validateProductionUrl(url, variableName) {
  if (!url.toLowerCase().startsWith('https://')) {
    throw new Error(`${variableName} must use HTTPS in production.`);
  }

  if (isLocalOrPrivateHost(getHostname(url))) {
    throw new Error(`${variableName} must not use a local or private network address in production.`);
  }

  return url;
}

function resolveApiUrl(primaryValue, variableName, serviceName) {
  const { target, isProduction } = getApiEnvironment();

  const primaryUrl = normalizeBaseUrl(primaryValue, variableName);
  const legacyUrl = normalizeBaseUrl(
    RAW_LEGACY_API_BASE_URL,
    'EXPO_PUBLIC_API_BASE_URL'
  );

  let url = primaryUrl || (!isProduction ? legacyUrl : '');

  if (!url && isProduction) {
    throw new Error(
      `${variableName} is required in production. Configure your ${serviceName} backend URL.`
    );
  }

  if (!url && target === 'device') {
    throw new Error(
      `${variableName} is required in device mode. Configure your computer's LAN backend URL.`
    );
  }

  if (!url && target === 'emulator') {
    url = ANDROID_EMULATOR_API_BASE_URL;
  }

  if (!url) {
    url = ANDROID_EMULATOR_API_BASE_URL;
  }

  return isProduction
    ? validateProductionUrl(url, variableName)
    : url;
}

export function getAuthApiBaseUrl() {
  const { isProduction } = getApiEnvironment();

  // In local development, use the existing backend for both services
  // unless a separate authentication URL has been configured.
  if (!isProduction && !readEnvValue(RAW_AUTH_API_BASE_URL)) {
    return getMainApiBaseUrl();
  }

  return resolveApiUrl(
    RAW_AUTH_API_BASE_URL,
    'EXPO_PUBLIC_AUTH_API_BASE_URL',
    'authentication'
  );
}

export function getMainApiBaseUrl() {
  return resolveApiUrl(
    RAW_MAIN_API_BASE_URL,
    'EXPO_PUBLIC_MAIN_API_BASE_URL',
    'main backend'
  );
}

// Authentication/profile endpoints belong to the Auth backend.
// Everything else defaults to the Main backend.
export function isAuthEndpoint(endpoint) {
  const value = typeof endpoint === 'string' ? endpoint : '';
  return (
    value.startsWith('/auth/') ||
    value === '/users/me' ||
    value.startsWith('/users/me?')
  );
}

export function getApiTargetForEndpoint(endpoint) {
  return isAuthEndpoint(endpoint) ? 'auth' : 'main';
}

// Backward compatibility: existing API calls continue using the main backend.
export function getApiBaseUrl() {
  return getMainApiBaseUrl();
}

export function buildAuthApiUrl(endpoint) {
  const baseUrl = getAuthApiBaseUrl();
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  return `${baseUrl}${normalizedEndpoint}`;
}

export function buildMainApiUrl(endpoint) {
  const baseUrl = getMainApiBaseUrl();
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  return `${baseUrl}${normalizedEndpoint}`;
}

// Kept for existing code; defaults to main backend.
export function buildApiUrl(endpoint) {
  return buildMainApiUrl(endpoint);
}
