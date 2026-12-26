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
  sealHackatimeKey,
} from '../../integrations/hackatime.js';
import { BadRequest, ServiceUnavailable } from '../../lib/errors.js';
import { findHackatimeToken, saveHackatimeLink, clearHackatimeLink } from './oauth.repo.js';
import { createOAuthFlow } from './oauth-flow.js';
import { removeHackatimeKeyFromRunningSpaces } from '../spaces/space-hackatime.service.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const flow = createOAuthFlow({
  cookie: 'hackatime_oauth_state',
  modes: ['hackatime'],
});

const finish = (res, params) => res.redirect(`/settings#${new URLSearchParams(params)}`);

const requireConfigured = (req, res, next) => {
  if (!hackatimeOAuthConfigured()) {
    throw new ServiceUnavailable('Connecting Hackatime is not set up on this server yet');
  }
  next();
};

router.post('/link', requireConfigured, requireAuth, async (req, res) => {
  const url = await flow.start(res, { authorizeUrl, userId: req.user.id });

  res.json({ success: true, data: { url } });
});

router.get('/callback', async (req, res) => {
  try {
    if (!hackatimeOAuthConfigured()) return finish(res, { hackatime_error: 'failed' });

    if (req.query.error) return finish(res, { hackatime_error: 'denied' });

    const { code, stateRow, error } = await flow.complete(req, res);
    if (error) return finish(res, { hackatime_error: error });

    const sessionUser = await getRequestUser(req);
    if (sessionUser && sessionUser.id !== stateRow.user_id) {
      return finish(res, { hackatime_error: 'user_mismatch' });
    }

    const tokenResponse = await requestAccessToken({ code, codeVerifier: stateRow.code_verifier });

    if (!tokenResponse.ok) {
      logger.error('Hackatime token exchange failed', { status: tokenResponse.status });
      return finish(res, { hackatime_error: 'token_failed' });
    }

    const { access_token: accessToken } = await tokenResponse.json();
    if (!accessToken) return finish(res, { hackatime_error: 'token_failed' });

    let apiKey;
    let profile;
    try {
      [apiKey, profile] = await Promise.all([fetchHackatimeKey(accessToken), fetchHackatimeProfile(accessToken)]);
    } catch (err) {
      logger.error('Reading the new Hackatime connection failed', { err });
      await revokeHackatimeToken(accessToken);
      return finish(res, { hackatime_error: 'key_failed' });
    }

    const previous = await findHackatimeToken(stateRow.user_id);
    await saveHackatimeLink(stateRow.user_id, {
      hackatime_api_key: sealHackatimeKey(apiKey),
      hackatime_user_id: profile?.id != null ? String(profile.id) : null,
      hackatime_token: encryptToken(accessToken),
      hackatime_linked_at: new Date(),
    });
    await revokeHackatimeToken(decryptToken(previous?.hackatime_token));

    finish(res, { hackatime: 'linked' });
  } catch (error) {
    logger.error('Hackatime callback error', { err: error });
    finish(res, { hackatime_error: 'failed' });
  }
});

router.post('/unlink', requireAuth, async (req, res) => {
  const { user } = req;

  if (!user.hackatime_linked_at) {
    throw new BadRequest('Hackatime is not connected');
  }

  await clearHackatimeLink(user.id);
  await Promise.all([
    revokeHackatimeToken(decryptToken(user.hackatime_token)),
    removeHackatimeKeyFromRunningSpaces(user.id),
  ]);

  res.json({ success: true, message: 'Hackatime disconnected' });
});

export default router;
