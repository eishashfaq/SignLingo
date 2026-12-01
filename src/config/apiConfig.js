const RAW_API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
const RAW_API_ENV = process.env.EXPO_PUBLIC_API_ENV;

const ANDROID_EMULATOR_API_BASE_URL = 'http://10.0.2.2:8000';
const SUPPORTED_API_ENVS = ['device', 'emulator', 'production'];

function readEnvValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeBaseUrl(value) {
  const normalized = readEnvValue(value).replace(/\/+$/, '');

  if (!normalized) {
    return '';
  }

  if (!/^https?:\/\//i.test(normalized)) {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL must start with http:// or https://.'
    );
  }

  const authorityMatch = /^https?:\/\/([^/?#]+)/i.exec(normalized);

  if (!authorityMatch || !authorityMatch[1]) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is missing a host.');
  }

  const authority = authorityMatch[1];

  if (authority.includes('@')) {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL must not include embedded credentials.'
    );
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

function isProductionRuntime(target) {
  const isDevRuntime = typeof __DEV__ === 'undefined' ? true : __DEV__;

  return target === 'production' || (target === '' && !isDevRuntime);
}

export function getApiBaseUrl() {
  const explicitUrl = normalizeBaseUrl(RAW_API_BASE_URL);
  const target = readEnvValue(RAW_API_ENV).toLowerCase();

  if (target && !SUPPORTED_API_ENVS.includes(target)) {
    throw new Error(
      `EXPO_PUBLIC_API_ENV must be one of: ${SUPPORTED_API_ENVS.join(', ')}.`
    );
  }

  if (explicitUrl) {
    if (isProductionRuntime(target)) {
      if (!explicitUrl.toLowerCase().startsWith('https://')) {
        throw new Error(
          'Production API URL must use HTTPS. Set EXPO_PUBLIC_API_BASE_URL to your hosted HTTPS backend URL.'
        );
      }

      if (isLocalOrPrivateHost(getHostname(explicitUrl))) {
        throw new Error(
          'Production API URL must not use localhost, an emulator address, or a private LAN address.'
        );
      }
    }

    return explicitUrl;
  }

  if (isProductionRuntime(target)) {
    throw new Error(
      'Production API URL is not configured. Set EXPO_PUBLIC_API_BASE_URL to your hosted HTTPS backend URL before building production.'
    );
  }

  if (target === 'device') {
    throw new Error(
      'Device mode requires EXPO_PUBLIC_API_BASE_URL. Set it to your computer LAN address, for example http://192.168.1.100:8000.'
    );
  }

  return ANDROID_EMULATOR_API_BASE_URL;
}

export function buildApiUrl(endpoint) {
  const baseUrl = getApiBaseUrl();
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  return `${baseUrl}${normalizedEndpoint}`;
}
