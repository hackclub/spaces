import { config } from '../lib/config.js';

const AUTHORIZE_URL = 'https://auth.hackclub.com/oauth/authorize';
const TOKEN_URL = 'https://auth.hackclub.com/oauth/token';
const ME_URL = 'https://auth.hackclub.com/api/v1/me';
const CHECK_URL = 'https://auth.hackclub.com/api/external/check';

export const VERIFIED_STATUSES = ['verified', 'verified_eligible', 'verified_but_over_18'];

export const isVerifiedStatus = (status) => VERIFIED_STATUSES.includes(status);

export const authorizeUrl = ({ state, codeChallenge }) => {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_id', config.hackclubAuth.clientId);
  url.searchParams.set('redirect_uri', config.hackclubAuth.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'email name verification_status');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
};

export const requestAccessToken = ({ code, codeVerifier }) => fetch(TOKEN_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    client_id: config.hackclubAuth.clientId,
    client_secret: config.hackclubAuth.clientSecret,
    redirect_uri: config.hackclubAuth.redirectUri,
    code,
    grant_type: 'authorization_code',
    ...(codeVerifier ? { code_verifier: codeVerifier } : {})
  }).toString()
});

export const requestIdentity = (accessToken) => fetch(ME_URL, {
  headers: { 'Authorization': `Bearer ${accessToken}` }
});

export const checkVerification = async (email) => {
  const response = await fetch(`${CHECK_URL}?email=${encodeURIComponent(email)}`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    throw new Error(`Hack Club verification check answered ${response.status}`);
  }
  const data = await response.json();
  return data.result || 'not_found';
};
