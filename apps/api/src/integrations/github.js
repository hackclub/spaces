import { config } from '../lib/config.js';
import { createTokenCrypto } from '../lib/crypto.js';
import { httpRequest } from '../lib/http-client.js';
import { logger } from '../lib/logger.js';

const githubUrl = (path) => new URL(path, config.github.url).toString();
const apiUrl = (path) => `${config.github.apiUrl}${path}`;
const PAGE_SIZE = 100;

const githubTokens = createTokenCrypto(() => config.github.tokenKey);

export const githubAppConfigured = () =>
  Boolean(
    config.github.clientId &&
    config.github.clientSecret &&
    config.github.appSlug &&
    config.github.redirectUri &&
    githubTokens.configured(),
  );

export const encryptGithubToken = githubTokens.encrypt;
export const decryptGithubToken = githubTokens.decrypt;

export const installUrl = () => githubUrl(`/apps/${encodeURIComponent(config.github.appSlug)}/installations/new`);

export const authorizeUrl = ({ state, codeChallenge }) => {
  const url = new URL(githubUrl('/login/oauth/authorize'));
  url.searchParams.set('client_id', config.github.clientId);
  url.searchParams.set('redirect_uri', config.github.redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
};

const expiryFrom = (seconds, now) => (Number(seconds) > 0 ? new Date(now + Number(seconds) * 1000) : null);

const requestTokens = async (params) => {
  const now = Date.now();
  const response = await httpRequest(githubUrl('/login/oauth/access_token'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      ...params,
    }),
    timeoutMs: 15000,
  });
  const data = await response.json().catch(() => null);

  if (response.ok && data?.access_token) {
    return {
      tokens: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || null,
        expiresAt: expiryFrom(data.expires_in, now),
        refreshExpiresAt: expiryFrom(data.refresh_token_expires_in, now),
      },
    };
  }
  return { status: response.status, error: data?.error || null };
};

export const exchangeGithubCode = ({ code, codeVerifier }) =>
  requestTokens({
    code,
    code_verifier: codeVerifier,
    redirect_uri: config.github.redirectUri,
  });

export const refreshGithubTokens = async (refreshToken) => {
  const result = await requestTokens({ grant_type: 'refresh_token', refresh_token: refreshToken });
  if (result.tokens || result.error === 'bad_refresh_token') return result;
  const error = new Error(`GitHub refused to refresh the token (${result.status} ${result.error || 'no error code'})`);
  error.status = result.status;
  throw error;
};

const githubApi = async (path, accessToken, timeoutMs = 10000) => {
  const response = await httpRequest(apiUrl(path), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Hack-Club-Spaces',
    },
    timeoutMs,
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

export const fetchGithubInstallations = async (accessToken) => {
  const data = await githubApi(`/user/installations?per_page=${PAGE_SIZE}`, accessToken);
  return (Array.isArray(data?.installations) ? data.installations : [])
    .filter((installation) => !installation.suspended_at)
    .map((installation) => ({
      id: installation.id,
      account: installation.account?.login || '',
      accountType: installation.account?.type || installation.target_type || 'User',
      allRepositories: installation.repository_selection === 'all',
      manageUrl: installation.html_url || null,
    }));
};

export const fetchInstallationRepos = async (accessToken, installationId, { maxPages = 3 } = {}) => {
  const repos = [];
  let total = 0;
  for (let page = 1; page <= maxPages; page++) {
    const data = await githubApi(
      `/user/installations/${encodeURIComponent(installationId)}/repositories?per_page=${PAGE_SIZE}&page=${page}`,
      accessToken,
    );
    const batch = Array.isArray(data?.repositories) ? data.repositories : [];
    total = Number(data?.total_count) || total;
    repos.push(
      ...batch.map((repo) => ({
        name: repo.full_name,
        private: Boolean(repo.private),
        description: repo.description || '',
        pushed_at: repo.pushed_at || null,
      })),
    );
    if (batch.length < PAGE_SIZE) break;
  }
  return { repos, total: Math.max(total, repos.length) };
};

const deleteAuthorization = async (kind, accessToken) => {
  if (!accessToken) return;
  try {
    const basic = Buffer.from(`${config.github.clientId}:${config.github.clientSecret}`).toString('base64');
    const response = await httpRequest(apiUrl(`/applications/${encodeURIComponent(config.github.clientId)}/${kind}`), {
      method: 'DELETE',
      headers: {
        Authorization: `Basic ${basic}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Hack-Club-Spaces',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ access_token: accessToken }),
    });
    if (!response.ok && response.status !== 404) {
      logger.error('GitHub refused to revoke access', { status: response.status });
    }
  } catch (err) {
    logger.error('Failed to revoke GitHub access', { err });
  }
};

export const revokeGithubGrant = (accessToken) => deleteAuthorization('grant', accessToken);

export const revokeGithubToken = (accessToken) => deleteAuthorization('token', accessToken);
