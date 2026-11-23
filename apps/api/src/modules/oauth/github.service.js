import pg from '../../lib/db.js';
import {
  decryptGithubToken,
  encryptGithubToken,
  fetchGithubAccount,
  refreshGithubTokens,
} from '../../integrations/github.js';
import {
  clearGithubLink,
  dropGithubTokens,
  dropGithubTokensIfUnchanged,
  findGithubLink,
  lockGithubLink,
  saveGithubLink,
  updateGithubUsername,
} from './oauth.repo.js';
import { logger } from '../../lib/logger.js';

export { clearGithubLink };

const MINUTE = 60 * 1000;

const GITHUB_API_MARGIN_MS = 5 * MINUTE;
export const GITHUB_SPACE_MARGIN_MS = 60 * MINUTE;

const timeLeft = (stamp) => (stamp ? new Date(stamp).getTime() - Date.now() : -Infinity);

export const githubStatus = (user) => {
  if (!user?.github_linked_at) return null;
  const refreshable =
    Boolean(user.github_refresh_token) &&
    (!user.github_refresh_token_expires_at || timeLeft(user.github_refresh_token_expires_at) > 0);
  return refreshable ? 'connected' : 'reconnect';
};

export const githubTokenFields = (tokens) => ({
  github_token: encryptGithubToken(tokens.accessToken),
  github_refresh_token: tokens.refreshToken ? encryptGithubToken(tokens.refreshToken) : null,
  github_token_expires_at: tokens.expiresAt,
  github_refresh_token_expires_at: tokens.refreshExpiresAt,
});

const lastsFor = (link, ms) => Boolean(link?.github_token) && timeLeft(link.github_token_expires_at) > ms;

const refreshLink = (userId, minValidityMs) =>
  pg.transaction(async (trx) => {
    await lockGithubLink(trx, userId);
    const link = await findGithubLink(userId, trx);
    if (githubStatus(link) !== 'connected') return { link: null, refreshed: false };
    if (lastsFor(link, minValidityMs)) return { link, refreshed: false };

    const refreshToken = decryptGithubToken(link.github_refresh_token);
    const result = refreshToken ? await refreshGithubTokens(refreshToken) : { error: 'bad_refresh_token' };
    if (!result.tokens) {
      await dropGithubTokens(userId, trx);
      return { link: null, refreshed: false };
    }

    const fields = githubTokenFields(result.tokens);
    await saveGithubLink(userId, fields, trx);
    return { link: { ...link, ...fields }, refreshed: true };
  });

export const githubAccessLost = (userId, github) => dropGithubTokensIfUnchanged(userId, github.storedToken);

export const currentGithubLogin = async (user, { minValidityMs = GITHUB_API_MARGIN_MS, checkAccount = false } = {}) => {
  if (githubStatus(user) !== 'connected') return null;

  let link = user;
  let refreshed = false;
  if (!lastsFor(user, minValidityMs)) {
    try {
      ({ link, refreshed } = await refreshLink(user.id, minValidityMs));
    } catch (err) {
      logger.error(`Failed to refresh the GitHub token of user ${user.id}`, { err });
      link = lastsFor(user, 0) ? user : null;
    }
  }

  const token = decryptGithubToken(link?.github_token);
  if (!token) return null;

  const github = {
    token,
    storedToken: link.github_token,
    login: link.github_username,
    id: link.github_user_id,
    name: '',
    expiresAt: new Date(link.github_token_expires_at),
    refreshed,
  };
  if (!checkAccount) return github;

  try {
    const account = await fetchGithubAccount(token, 5000);
    if (account.login !== link.github_username) {
      await updateGithubUsername(user.id, account.login);
    }
    return { ...github, ...account };
  } catch (err) {
    if (err.status === 401) {
      await githubAccessLost(user.id, github);
      return null;
    }
    logger.error(`Failed to check the GitHub connection of user ${user.id}`, { err });
    return github;
  }
};
