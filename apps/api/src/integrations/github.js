import { config } from '../lib/config.js';
import { createTokenCrypto } from '../lib/crypto.js';
import { httpRequest } from '../lib/http-client.js';
import { logger } from '../lib/logger.js';

const githubUrl = (path) => new URL(path, config.github.url).toString();
const apiUrl = (path) => `${config.github.apiUrl}${path}`;

export const GITHUB_SCOPES = ['public_repo', 'read:org', 'workflow'];

const githubTokens = createTokenCrypto(() => config.github.tokenKey);

export const githubOAuthConfigured = () =>
  Boolean(
    config.github.clientId && config.github.clientSecret && config.github.redirectUri && githubTokens.configured(),
  );

export const encryptGithubToken = githubTokens.encrypt;
export const decryptGithubToken = githubTokens.decrypt;

export const authorizeUrl = ({ state, codeChallenge }) => {
  const url = new URL(githubUrl('/login/oauth/authorize'));
  url.searchParams.set('client_id', config.github.clientId);
  url.searchParams.set('redirect_uri', config.github.redirectUri);
  url.searchParams.set('scope', GITHUB_SCOPES.join(' '));
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
};

export const exchangeGithubCode = async ({ code, codeVerifier }) => {
  const response = await httpRequest(githubUrl('/login/oauth/access_token'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      code,
      code_verifier: codeVerifier,
      redirect_uri: config.github.redirectUri,
    }),
    timeoutMs: 15000,
  });
  const data = await response.json().catch(() => null);

  if (response.ok && data?.access_token) {
    return {
      token: data.access_token,
      scopes: String(data.scope || '')
        .split(',')
        .map((scope) => scope.trim())
        .filter(Boolean),
    };
  }
  return { status: response.status, error: data?.error || null };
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
    throw Object.assign(new Error(`GitHub answered ${response.status}`), { status: response.status });
  }
  return response.json();
};

export const fetchGithubAccount = async (accessToken, timeoutMs) => {
  const profile = await githubApi('/user', accessToken, timeoutMs);
  if (!profile?.login || profile.id == null) throw new Error('GitHub returned no account');
  return { login: profile.login, id: String(profile.id), name: profile.name || '' };
};

export const fetchGithubRepos = async (accessToken) => {
  const repos = await githubApi(
    '/user/repos?per_page=100&sort=pushed&visibility=public&affiliation=owner,collaborator,organization_member',
    accessToken,
  );
  return (Array.isArray(repos) ? repos : [])
    .filter((repo) => !repo.private)
    .map((repo) => ({
      name: repo.full_name,
      private: false,
      description: repo.description || '',
      pushed_at: repo.pushed_at || null,
    }));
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
