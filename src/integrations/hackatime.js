import { config } from '../lib/config.js';
import { createTokenCrypto } from '../lib/crypto.js';

const HACKATIME_URL = config.hackatime.url;
const HEARTBEAT_PAGE_SIZE = 5000;

export const HACKATIME_SCOPES = 'profile read';
export const AUTHORIZE_URL = new URL('/oauth/authorize', HACKATIME_URL).toString();
export const TOKEN_URL = new URL('/oauth/token', HACKATIME_URL).toString();
const REVOKE_URL = new URL('/oauth/revoke', HACKATIME_URL).toString();
const ME_URL = new URL('/api/v1/authenticated/me', HACKATIME_URL).toString();
const API_KEYS_URL = new URL('/api/v1/authenticated/api_keys', HACKATIME_URL).toString();

const hackatimeTokens = createTokenCrypto(() => config.hackatime.tokenKey);

export const hackatimeOAuthConfigured = () => Boolean(
  config.hackatime.clientId
  && config.hackatime.clientSecret
  && config.hackatime.redirectUri
  && hackatimeTokens.configured()
);

export const encryptToken = hackatimeTokens.encrypt;
export const decryptToken = hackatimeTokens.decrypt;

export const sealHackatimeKey = (key) => (key && hackatimeTokens.configured() ? hackatimeTokens.encrypt(key) : key ?? null);

export const readHackatimeKey = (stored) => (typeof stored === 'string' && stored.startsWith('v1.') ? hackatimeTokens.decrypt(stored) : stored ?? null);

export const authorizeUrl = ({ state, codeChallenge }) => {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_id', config.hackatime.clientId);
  url.searchParams.set('redirect_uri', config.hackatime.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', HACKATIME_SCOPES);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
};

export const requestAccessToken = ({ code, codeVerifier }) => fetch(TOKEN_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.hackatime.redirectUri,
    client_id: config.hackatime.clientId,
    client_secret: config.hackatime.clientSecret,
    code_verifier: codeVerifier
  }),
  signal: AbortSignal.timeout(15000)
});

const authorizedGet = async (url, accessToken, timeoutMs) => {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    const error = new Error(`Hackatime answered ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
};

export const isHackatimeKey = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);

export const fetchHackatimeProfile = (accessToken, timeoutMs = 15000) => authorizedGet(ME_URL, accessToken, timeoutMs);

export const fetchHackatimeKey = async (accessToken, timeoutMs = 15000) => {
  const token = (await authorizedGet(API_KEYS_URL, accessToken, timeoutMs))?.token;
  if (!isHackatimeKey(token)) throw new Error('Hackatime returned no usable API key');
  return token;
};

export const revokeHackatimeToken = async (accessToken) => {
  if (!accessToken) return;
  try {
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        token: accessToken,
        client_id: config.hackatime.clientId,
        client_secret: config.hackatime.clientSecret
      }),
      signal: AbortSignal.timeout(10000)
    });
  } catch (err) {
    console.error('Failed to revoke Hackatime token:', err.message);
  }
};

export const hackatimeAdminConfigured = () => Boolean(config.hackatime.adminKey);

export const adminGet = async (path, params = {}, { timeoutMs = 60000 } = {}) => {
  const url = new URL(`/api/admin/v1/${path}`, HACKATIME_URL);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, String(value));
  }
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${config.hackatime.adminKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Hackatime ${path} answered ${response.status}${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return response.json();
};

export const fetchHeartbeats = async ({ hackatimeUserId, machine, start, end }) => {
  const heartbeats = [];
  for (let offset = 0; ; offset += HEARTBEAT_PAGE_SIZE) {
    const data = await adminGet('user/heartbeats', {
      user_id: hackatimeUserId,
      machine,
      start_date: start ? Math.floor(start / 1000) : undefined,
      end_date: end ? Math.floor(end / 1000) : undefined,
      limit: HEARTBEAT_PAGE_SIZE,
      offset
    });
    const page = data.heartbeats ?? [];
    heartbeats.push(...page.filter((heartbeat) => !heartbeat.hidden));
    if (!data.has_more || page.length === 0) break;
  }
  return heartbeats;
};

export const fetchCurrentUserId = async (apiKey) => {
  const response = await fetch(new URL('/api/hackatime/v1/users/current', HACKATIME_URL), {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000)
  });
  if (response.status === 401 || response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error(`Hackatime users/current answered ${response.status}`);

  return (await response.json())?.data?.id ?? null;
};
