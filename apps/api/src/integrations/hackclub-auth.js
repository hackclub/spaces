import { config } from '../lib/config.js';
import { httpRequest, fetchJson } from '../lib/http-client.js';

const authUrl = (path) => new URL(path, config.hackclubAuth.url).toString();
const AUTHORIZE_URL = authUrl('/oauth/authorize');
const TOKEN_URL = authUrl('/oauth/token');
const ME_URL = authUrl('/api/v1/me');
const CHECK_URL = authUrl('/api/external/check');

const VERIFIED_STATUSES = ['verified', 'verified_eligible', 'verified_but_over_18'];

export const isVerifiedStatus = (status) => VERIFIED_STATUSES.includes(status);

export const authorizeUrl = ({ state, codeChallenge }) => {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_id', config.hackclubAuth.clientId);
  url.searchParams.set('redirect_uri', config.hackclubAuth.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'email name verification_status slack_id');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
};

export const requestAccessToken = ({ code, codeVerifier }) =>
  httpRequest(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.hackclubAuth.clientId,
      client_secret: config.hackclubAuth.clientSecret,
      redirect_uri: config.hackclubAuth.redirectUri,
      code,
      grant_type: 'authorization_code',
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    }).toString(),
    timeoutMs: 15000,
  });

export const requestIdentity = (accessToken) =>
  httpRequest(ME_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeoutMs: 15000,
  });

export const checkVerification = async (email) => {
  const data = await fetchJson(`${CHECK_URL}?email=${encodeURIComponent(email)}`, { retries: 1 });
  return data.result || 'not_found';
};
