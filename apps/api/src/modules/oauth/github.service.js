import { decryptGithubToken, fetchGithubAccount } from '../../integrations/github.js';
import { clearGithubLink, dropGithubTokenIfUnchanged, updateGithubUsername } from './oauth.repo.js';
import { logger } from '../../lib/logger.js';

export { clearGithubLink };

export const githubStatus = (user) => {
  if (!user?.github_linked_at) return null;
  return user.github_token ? 'connected' : 'reconnect';
};

export const githubAccessLost = (userId, github) => dropGithubTokenIfUnchanged(userId, github.storedToken);

export const currentGithubLogin = async (user, { checkAccount = false } = {}) => {
  if (githubStatus(user) !== 'connected') return null;

  const token = decryptGithubToken(user.github_token);
  if (!token) return null;

  const github = {
    token,
    storedToken: user.github_token,
    login: user.github_username,
    id: user.github_user_id,
    name: '',
  };
  if (!checkAccount) return github;

  try {
    const account = await fetchGithubAccount(token, 5000);
    if (account.login !== user.github_username) {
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
