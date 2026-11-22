import { decryptGithubToken, fetchGithubAccount } from '../../integrations/github.js';
import { clearGithubLink, updateGithubUsername } from './oauth.repo.js';

export { clearGithubLink };

export const currentGithubLogin = async (user) => {
  const accessToken = decryptGithubToken(user?.github_token);
  if (!accessToken) return null;

  try {
    const account = await fetchGithubAccount(accessToken, 5000);
    if (account.login !== user.github_username) {
      await updateGithubUsername(user.id, account.login);
    }
    return { token: accessToken, ...account };
  } catch (err) {
    if (err.status === 401) {
      await clearGithubLink(user.id);
      return null;
    }
    console.error(`Failed to check the GitHub connection of user ${user.id}:`, err.message);
    if (!user.github_username || !user.github_user_id) return null;
    return { token: accessToken, login: user.github_username, id: user.github_user_id, name: '' };
  }
};
