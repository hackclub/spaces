import { config } from '../lib/config.js';
import { createTokenCrypto } from '../lib/crypto.js';

export const GITHUB_SCOPES = 'repo read:org workflow';
const GITHUB_URL = config.github.url;
const API_URL = config.github.apiUrl;
export const AUTHORIZE_URL = new URL('/login/oauth/authorize', GITHUB_URL).toString();
export const TOKEN_URL = new URL('/login/oauth/access_token', GITHUB_URL).toString();

const githubTokens = createTokenCrypto(() => config.github.tokenKey);

export const githubOAuthConfigured = () => Boolean(
  config.github.clientId
  && config.github.clientSecret
  && config.github.redirectUri
  && githubTokens.configured()
);

export const encryptGithubToken = githubTokens.encrypt;
export const decryptGithubToken = githubTokens.decrypt;

export const authorizeUrl = (state) => {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_id', config.github.clientId);
  url.searchParams.set('redirect_uri', config.github.redirectUri);
  url.searchParams.set('scope', GITHUB_SCOPES);
  url.searchParams.set('state', state);
  return url.toString();
};

export const requestAccessToken = (code) => fetch(TOKEN_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
  body: new URLSearchParams({
    client_id: config.github.clientId,
    client_secret: config.github.clientSecret,
    code,
    redirect_uri: config.github.redirectUri
  }),
  signal: AbortSignal.timeout(15000)
});

const githubApi = async (path, accessToken, timeoutMs = 10000) => {
  const response = await fetch(`${API_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Hack-Club-Spaces'
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    const error = new Error(`GitHub answered ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
};

export const fetchGithubAccount = async (accessToken, timeoutMs) => {
  const profile = await githubApi('/user', accessToken, timeoutMs);
  if (!profile?.login || profile.id == null) throw new Error('GitHub returned no account');
  return { login: profile.login, id: String(profile.id), name: profile.name || '' };
};

export const fetchGithubRepos = async (accessToken) => {
  const repos = await githubApi('/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member', accessToken);
  return Array.isArray(repos)
    ? repos.map((repo) => ({
        name: repo.full_name,
        private: Boolean(repo.private),
        description: repo.description || '',
        pushed_at: repo.pushed_at || null
      }))
    : [];
};

export const revokeGithubGrant = async (accessToken) => {
  if (!accessToken) return;
  try {
    const basic = Buffer.from(`${config.github.clientId}:${config.github.clientSecret}`).toString('base64');
    await fetch(`${API_URL}/applications/${encodeURIComponent(config.github.clientId)}/grant`, {
      method: 'DELETE',
      headers: {
        Authorization: `Basic ${basic}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Hack-Club-Spaces',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ access_token: accessToken }),
      signal: AbortSignal.timeout(10000)
    });
  } catch (err) {
    console.error('Failed to revoke GitHub access:', err.message);
  }
};
