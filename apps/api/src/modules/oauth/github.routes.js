import express from 'express';
import { requireAuth, getRequestUser } from '../auth/auth.middleware.js';
import {
  githubOAuthConfigured,
  authorizeUrl,
  exchangeGithubCode,
  encryptGithubToken,
  decryptGithubToken,
  fetchGithubAccount,
  fetchGithubRepos,
  revokeGithubGrant,
  revokeGithubToken,
} from '../../integrations/github.js';
import { BadRequest, ServiceUnavailable } from '../../lib/errors.js';
import { findGithubLink, saveGithubLink } from './oauth.repo.js';
import { createOAuthFlow } from './oauth-flow.js';
import { clearGithubLink, currentGithubLogin, githubAccessLost } from './github.service.js';
import { signOutRunningSpaces } from '../spaces/space-github.service.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const flow = createOAuthFlow({
  cookie: 'github_oauth_state',
  path: '/api/v1/oauth/github',
  modes: ['github', 'github-retry'],
});

const finish = (res, params) => res.redirect(`/settings#${new URLSearchParams(params)}`);

const requireConfigured = (req, res, next) => {
  if (!githubOAuthConfigured()) {
    throw new ServiceUnavailable('Connecting GitHub is not set up on this server yet');
  }
  next();
};

const revokePreviousLink = async (previous, account) => {
  const previousToken = decryptGithubToken(previous?.github_token);
  if (!previousToken) return;
  if (previous.github_user_id && previous.github_user_id !== account.id) {
    await revokeGithubGrant(previousToken);
  } else {
    await revokeGithubToken(previousToken);
  }
};

const withGithub = async (user, empty, task) => {
  const github = await currentGithubLogin(user);
  if (!github) return empty;
  try {
    return await task(github);
  } catch (err) {
    if (err.status === 401) {
      await githubAccessLost(user.id, github);
    } else {
      logger.error(`Reading GitHub for user ${user.id} failed`, { err });
    }
    return empty;
  }
};

router.post('/link', requireConfigured, requireAuth, async (req, res) => {
  const url = await flow.start(res, { authorizeUrl, userId: req.user.id });

  res.json({ success: true, data: { url } });
});

router.get('/callback', async (req, res) => {
  try {
    if (!githubOAuthConfigured()) return finish(res, { github_error: 'failed' });

    if (req.query.error) return finish(res, { github_error: 'denied' });

    const { code, stateRow, error: stateError } = await flow.complete(req, res);
    if (stateError) return finish(res, { github_error: stateError });

    const sessionUser = await getRequestUser(req);
    if (sessionUser && sessionUser.id !== stateRow.user_id) {
      return finish(res, { github_error: 'user_mismatch' });
    }

    const { token, scopes, status, error } = await exchangeGithubCode({ code, codeVerifier: stateRow.code_verifier });
    if (!token) {
      logger.error('GitHub token exchange failed', { status, error });
      return finish(res, { github_error: 'token_failed' });
    }
    if (scopes.includes('repo')) {
      await revokeGithubGrant(token);
      if (stateRow.mode === 'github-retry') {
        logger.error('GitHub kept granting the full repo scope after the old authorization was revoked');
        return finish(res, { github_error: 'failed' });
      }
      return res.redirect(await flow.start(res, { authorizeUrl, mode: 'github-retry', userId: stateRow.user_id }));
    }

    let account;
    try {
      account = await fetchGithubAccount(token);
    } catch (err) {
      logger.error('Reading the new GitHub connection failed', { err });
      await revokeGithubToken(token);
      return finish(res, { github_error: 'account_failed' });
    }

    const previous = await findGithubLink(stateRow.user_id);
    await saveGithubLink(stateRow.user_id, {
      github_token: encryptGithubToken(token),
      github_user_id: account.id,
      github_username: account.login,
      github_linked_at: new Date(),
    });
    await revokePreviousLink(previous, account);

    finish(res, { github: 'linked' });
  } catch (error) {
    logger.error('GitHub callback error', { err: error });
    finish(res, { github_error: 'failed' });
  }
});

router.post('/unlink', requireAuth, async (req, res) => {
  const { user } = req;

  if (!user.github_linked_at) {
    throw new BadRequest('GitHub is not connected');
  }

  const github = await currentGithubLogin(user);
  await clearGithubLink(user.id);
  await revokeGithubGrant(github?.token);
  await signOutRunningSpaces(user.id);

  res.json({ success: true, message: 'GitHub disconnected' });
});

router.get('/repos', requireAuth, async (req, res) => {
  const repos = await withGithub(req.user, [], ({ token }) => fetchGithubRepos(token));

  res.json({ success: true, data: repos });
});

export default router;
