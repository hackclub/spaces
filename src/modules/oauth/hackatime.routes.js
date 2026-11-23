import express from 'express';
import { requireAuth, getRequestUser } from '../auth/auth.middleware.js';
import {
  hackatimeOAuthConfigured,
  authorizeUrl,
  requestAccessToken,
  encryptToken,
  decryptToken,
  fetchHackatimeProfile,
  fetchHackatimeKey,
  revokeHackatimeToken,
  sealHackatimeKey
} from '../../integrations/hackatime.js';
import { BadRequest, ServiceUnavailable } from '../../lib/errors.js';
import { createPkcePair, randomHex, safeEqual } from '../../lib/crypto.js';
import { deleteStatesOlderThan, insertState, takeState, findHackatimeToken, saveHackatimeLink, clearHackatimeLink } from './oauth.repo.js';

const router = express.Router();

const STATE_TTL_MS = 10 * 60 * 1000;
const STATE_COOKIE = 'hackatime_oauth_state';
const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: true,
  path: '/api/v1/oauth/hackatime',
  maxAge: STATE_TTL_MS
};

const finish = (res, params) => res.redirect(`/settings#${new URLSearchParams(params)}`);

const requireConfigured = (req, res, next) => {
  if (!hackatimeOAuthConfigured()) {
    throw new ServiceUnavailable('Connecting Hackatime is not set up on this server yet');
  }
  next();
};

router.post('/link', requireConfigured, requireAuth, async (req, res) => {
  const { user } = req;

  await deleteStatesOlderThan(new Date(Date.now() - STATE_TTL_MS));

  const state = randomHex(32);
  const { codeVerifier, codeChallenge } = createPkcePair();

  await insertState({
    state,
    mode: 'hackatime',
    user_id: user.id,
    code_verifier: codeVerifier,
    created_at: new Date()
  });

  res.cookie(STATE_COOKIE, state, STATE_COOKIE_OPTIONS);
  res.json({ success: true, data: { url: authorizeUrl({ state, codeChallenge }) } });
});

router.get('/callback', async (req, res) => {
  try {
    if (!hackatimeOAuthConfigured()) return finish(res, { hackatime_error: 'failed' });

    const { code, state, error: oauthError } = req.query;

    if (oauthError) return finish(res, { hackatime_error: 'denied' });
    if (typeof code !== 'string' || !safeEqual(req.cookies?.[STATE_COOKIE], state)) {
      return finish(res, { hackatime_error: 'invalid_state' });
    }
    res.clearCookie(STATE_COOKIE, STATE_COOKIE_OPTIONS);

    const stateRow = await takeState(state, 'hackatime', ['user_id', 'code_verifier', 'created_at']);

    if (!stateRow || Date.now() - new Date(stateRow.created_at).getTime() > STATE_TTL_MS) {
      return finish(res, { hackatime_error: 'state_expired' });
    }

    const sessionUser = await getRequestUser(req);
    if (sessionUser && sessionUser.id !== stateRow.user_id) {
      return finish(res, { hackatime_error: 'user_mismatch' });
    }

    const tokenResponse = await requestAccessToken({ code, codeVerifier: stateRow.code_verifier });

    if (!tokenResponse.ok) {
      console.error('Hackatime token exchange failed:', tokenResponse.status);
      return finish(res, { hackatime_error: 'token_failed' });
    }

    const { access_token: accessToken } = await tokenResponse.json();
    if (!accessToken) return finish(res, { hackatime_error: 'token_failed' });

    let apiKey;
    let profile;
    try {
      [apiKey, profile] = await Promise.all([fetchHackatimeKey(accessToken), fetchHackatimeProfile(accessToken)]);
    } catch (err) {
      console.error('Reading the new Hackatime connection failed:', err.message);
      await revokeHackatimeToken(accessToken);
      return finish(res, { hackatime_error: 'key_failed' });
    }

    const previous = await findHackatimeToken(stateRow.user_id);
    await saveHackatimeLink(stateRow.user_id, {
      hackatime_api_key: sealHackatimeKey(apiKey),
      hackatime_user_id: profile?.id != null ? String(profile.id) : null,
      hackatime_token: encryptToken(accessToken),
      hackatime_linked_at: new Date()
    });
    await revokeHackatimeToken(decryptToken(previous?.hackatime_token));

    finish(res, { hackatime: 'linked' });
  } catch (error) {
    console.error('Hackatime callback error:', error);
    finish(res, { hackatime_error: 'failed' });
  }
});

router.post('/unlink', requireAuth, async (req, res) => {
  const { user } = req;

  if (!user.hackatime_linked_at) {
    throw new BadRequest('Hackatime is not connected');
  }

  await clearHackatimeLink(user.id);
  await revokeHackatimeToken(decryptToken(user.hackatime_token));

  res.json({ success: true, message: 'Hackatime disconnected' });
});

export default router;
