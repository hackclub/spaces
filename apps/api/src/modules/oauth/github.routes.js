import express from 'express';
import { requireAuth, getRequestUser } from '../auth/auth.middleware.js';
import {
  githubAppConfigured,
  authorizeUrl,
  installUrl,
  exchangeGithubCode,
  decryptGithubToken,
  fetchGithubAccount,
  fetchGithubInstallations,
  fetchInstallationRepos,
  revokeGithubGrant,
  revokeGithubToken,
} from '../../integrations/github.js';
import { BadRequest, ServiceUnavailable } from '../../lib/errors.js';
import { findGithubLink, saveGithubLink } from './oauth.repo.js';
import { createOAuthFlow } from './oauth-flow.js';
import { clearGithubLink, currentGithubLogin, githubAccessLost, githubTokenFields } from './github.service.js';
import { githubLoginFor, signOutRunningSpaces } from '../spaces/space-github.service.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const MAX_INSTALLATIONS = 10;

const flow = createOAuthFlow({ cookie: 'github_oauth_state', path: '/api/v1/oauth/github', modes: ['github'] });

const finish = (res, params) => res.redirect(`/settings#${new URLSearchParams(params)}`);

const requireConfigured = (req, res, next) => {
  if (!githubAppConfigured()) {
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
  const github = await githubLoginFor(user);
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

const byLastPush = (a, b) => (Date.parse(b.pushed_at) || 0) - (Date.parse(a.pushed_at) || 0);

router.post('/link', requireConfigured, requireAuth, async (req, res) => {
  const url = await flow.start(res, { authorizeUrl, userId: req.user.id });

  res.json({ success: true, data: { url } });
});

router.get('/callback', async (req, res) => {
  try {
    if (!githubAppConfigured()) return finish(res, { github_error: 'failed' });

    if (req.query.error) return finish(res, { github_error: 'denied' });

    const { code, stateRow, error: stateError } = await flow.complete(req, res);
    if (stateError) return finish(res, { github_error: stateError });

    const sessionUser = await getRequestUser(req);
    if (sessionUser && sessionUser.id !== stateRow.user_id) {
      return finish(res, { github_error: 'user_mismatch' });
    }

    const { tokens, status, error } = await exchangeGithubCode({ code, codeVerifier: stateRow.code_verifier });
    if (!tokens) {
      logger.error('GitHub token exchange failed', { status, error });
      return finish(res, { github_error: 'token_failed' });
    }
    if (!tokens.refreshToken || !tokens.expiresAt) {
      logger.error(
        'GitHub returned a user token that never expires. Turn on "Expire user authorization tokens" in the GitHub App settings.',
      );
      await revokeGithubToken(tokens.accessToken);
      return finish(res, { github_error: 'failed' });
    }

    let account;
    try {
      account = await fetchGithubAccount(tokens.accessToken);
    } catch (err) {
      logger.error('Reading the new GitHub connection failed', { err });
      await revokeGithubToken(tokens.accessToken);
      return finish(res, { github_error: 'account_failed' });
    }

    const previous = await findGithubLink(stateRow.user_id);
    await saveGithubLink(stateRow.user_id, {
      ...githubTokenFields(tokens),
      github_user_id: account.id,
      github_username: account.login,
      github_linked_at: new Date(),
    });
    await revokePreviousLink(previous, account);

    const installations = await fetchGithubInstallations(tokens.accessToken).catch((err) => {
      logger.error('Listing the GitHub App installations failed', { err });
      return null;
    });
    if (installations && installations.length === 0) {
      return res.redirect(installUrl());
    }

    finish(res, { github: 'linked' });
  } catch (error) {
    logger.error('GitHub callback error', { err: error });
    finish(res, { github_error: 'failed' });
  }
});

router.get('/setup', (req, res) => {
  finish(res, { github: req.query.setup_action === 'request' ? 'requested' : 'installed' });
});

router.post('/unlink', requireAuth, async (req, res) => {
  const { user } = req;

  if (!user.github_linked_at) {
    throw new BadRequest('GitHub is not connected');
  }

  const github = await currentGithubLogin(user, { minValidityMs: 60 * 1000 });
  await clearGithubLink(user.id);
  await revokeGithubGrant(github?.token);
  await signOutRunningSpaces(user.id);

  res.json({ success: true, message: 'GitHub disconnected' });
});

router.get('/repos', requireAuth, async (req, res) => {
  const repos = await withGithub(req.user, [], async ({ token }) => {
    const installations = await fetchGithubInstallations(token);
    const lists = await Promise.all(
      installations.slice(0, MAX_INSTALLATIONS).map((installation) => fetchInstallationRepos(token, installation.id)),
    );
    const unique = new Map(lists.flatMap((list) => list.repos).map((repo) => [repo.name, repo]));
    return [...unique.values()].sort(byLastPush);
  });

  res.json({ success: true, data: repos });
});

router.get('/access', requireAuth, async (req, res) => {
  const unavailable = { install_url: installUrl(), installations: null };
  const access = await withGithub(req.user, null, async ({ token }) => {
    const installations = await fetchGithubInstallations(token);
    return {
      install_url: installUrl(),
      installations: await Promise.all(
        installations.slice(0, MAX_INSTALLATIONS).map(async (installation) => {
          const selected = installation.allRepositories
            ? null
            : await fetchInstallationRepos(token, installation.id, { maxPages: 1 });
          return {
            id: installation.id,
            account: installation.account,
            account_type: installation.accountType,
            all_repositories: installation.allRepositories,
            repositories: selected ? selected.repos.map((repo) => repo.name).sort() : [],
            repository_count: selected ? selected.total : null,
            manage_url: installation.manageUrl,
          };
        }),
      ),
    };
  });

  res.json({ success: true, data: access ?? (req.user.github_linked_at ? unavailable : null) });
});

export default router;
