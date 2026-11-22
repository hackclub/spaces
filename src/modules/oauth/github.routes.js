import express from 'express';
import { requireAuth, getRequestUser } from '../auth/auth.middleware.js';
import {
  githubOAuthConfigured,
  authorizeUrl,
  requestAccessToken,
  encryptGithubToken,
  decryptGithubToken,
  fetchGithubAccount,
  fetchGithubRepos,
  revokeGithubGrant
} from '../../integrations/github.js';
import { BadRequest, ServiceUnavailable } from '../../lib/errors.js';
import { randomHex, safeEqual } from '../../lib/crypto.js';
import { deleteStatesOlderThan, insertState, takeState, saveGithubLink } from './oauth.repo.js';
import { clearGithubLink } from './github.service.js';

const router = express.Router();

const STATE_TTL_MS = 10 * 60 * 1000;
const STATE_COOKIE = 'github_oauth_state';
const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: true,
  path: '/api/v1/oauth/github',
  maxAge: STATE_TTL_MS
};

const finish = (res, params) => res.redirect(`/settings#${new URLSearchParams(params)}`);

const requireConfigured = (req, res, next) => {
  if (!githubOAuthConfigured()) {
    throw new ServiceUnavailable('Connecting GitHub is not set up on this server yet');
  }
  next();
};

router.post('/link', requireConfigured, requireAuth, async (req, res) => {
  const { user } = req;

  await deleteStatesOlderThan(new Date(Date.now() - STATE_TTL_MS));

  const state = randomHex(32);
  await insertState({ state, mode: 'github', user_id: user.id, created_at: new Date() });

  res.cookie(STATE_COOKIE, state, STATE_COOKIE_OPTIONS);
  res.json({ success: true, url: authorizeUrl(state) });
});

router.get('/callback', async (req, res) => {
  try {
    if (!githubOAuthConfigured()) return finish(res, { github_error: 'failed' });

    const { code, state, error: oauthError } = req.query;

    if (oauthError) return finish(res, { github_error: 'denied' });
    if (typeof code !== 'string' || !safeEqual(req.cookies?.[STATE_COOKIE], state)) {
      return finish(res, { github_error: 'invalid_state' });
    }
    res.clearCookie(STATE_COOKIE, STATE_COOKIE_OPTIONS);

    const stateRow = await takeState(state, 'github', ['user_id', 'created_at']);

    if (!stateRow || Date.now() - new Date(stateRow.created_at).getTime() > STATE_TTL_MS) {
      return finish(res, { github_error: 'state_expired' });
    }

    const sessionUser = await getRequestUser(req);
    if (sessionUser && sessionUser.id !== stateRow.user_id) {
      return finish(res, { github_error: 'user_mismatch' });
    }

    const tokenResponse = await requestAccessToken(code);

    const tokenData = tokenResponse.ok ? await tokenResponse.json() : null;
    const accessToken = tokenData?.access_token;
    if (!accessToken) {
      console.error('GitHub token exchange failed:', tokenResponse.status, tokenData?.error);
      return finish(res, { github_error: 'token_failed' });
    }

    let account;
    try {
      account = await fetchGithubAccount(accessToken);
    } catch (err) {
      console.error('Reading the new GitHub connection failed:', err.message);
      await revokeGithubGrant(accessToken);
      return finish(res, { github_error: 'account_failed' });
    }

    await saveGithubLink(stateRow.user_id, {
      github_token: encryptGithubToken(accessToken),
      github_user_id: account.id,
      github_username: account.login,
      github_linked_at: new Date()
    });

    finish(res, { github: 'linked' });
  } catch (error) {
    console.error('GitHub callback error:', error);
    finish(res, { github_error: 'failed' });
  }
});

router.post('/unlink', requireAuth, async (req, res) => {
  const { user } = req;

  if (!user.github_linked_at) {
    throw new BadRequest('GitHub is not connected');
  }

  await clearGithubLink(user.id);
  await revokeGithubGrant(decryptGithubToken(user.github_token));

  res.json({ success: true, message: 'GitHub disconnected' });
});

router.get('/repos', requireAuth, async (req, res) => {
  const { user } = req;

  const accessToken = decryptGithubToken(user.github_token);
  if (!accessToken) return res.json({ success: true, data: [] });

  try {
    res.json({ success: true, data: await fetchGithubRepos(accessToken) });
  } catch (err) {
    if (err.status === 401) await clearGithubLink(user.id);
    res.json({ success: true, data: [] });
  }
});

export default router;
