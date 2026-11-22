import express from 'express';
import { requireAuth, getRequestUser } from '../auth/auth.middleware.js';
import { createSession, setSessionCookie } from '../sessions/sessions.service.js';
import { oauthLoginLimiter } from '../../lib/http/rate-limit.js';
import { normalizeEmail } from '../../lib/validation.js';
import { BadGateway, BadRequest } from '../../lib/errors.js';
import { createPkcePair, randomHex, safeEqual } from '../../lib/crypto.js';
import { authorizeUrl, requestAccessToken, requestIdentity, requestVerificationStatus } from '../../integrations/hackclub-auth.js';
import { updateVerificationStatus } from '../users/users.repo.js';
import { deleteStatesOlderThan, insertState, findHackclubState, deleteState } from './oauth.repo.js';
import { resolveHackclubUser } from './hackclub.service.js';

const router = express.Router();

const STATE_TTL_MS = 10 * 60 * 1000;
const STATE_COOKIE = 'oauth_state';
const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: true,
  path: '/api/v1/oauth',
  maxAge: STATE_TTL_MS
};

const setStateCookie = (res, state) => {
  res.cookie(STATE_COOKIE, state, STATE_COOKIE_OPTIONS);
};

const cleanupExpiredStates = () => deleteStatesOlderThan(new Date(Date.now() - STATE_TTL_MS));

const startAuthorization = async (mode, userId) => {
  const state = randomHex(32);
  const { codeVerifier, codeChallenge } = createPkcePair();

  await insertState({
    state,
    mode,
    user_id: userId,
    code_verifier: codeVerifier,
    created_at: new Date()
  });

  return { state, url: authorizeUrl({ state, codeChallenge }) };
};

router.get('/hackclub/login', oauthLoginLimiter, async (req, res) => {
  try {
    await cleanupExpiredStates();

    const { state, url } = await startAuthorization('login', null);

    setStateCookie(res, state);
    res.redirect(url);
  } catch (error) {
    console.error('Error initiating OAuth login:', error);
    res.redirect('/?error=oauth_init_failed');
  }
});

router.post('/hackclub/link', requireAuth, async (req, res) => {
  const { user } = req;

  if (user.hackclub_id) {
    throw new BadRequest('Account already linked to Hack Club');
  }

  await cleanupExpiredStates();

  const { state, url } = await startAuthorization('link', user.id);

  setStateCookie(res, state);
  res.json({ success: true, url });
});

router.get('/callback', async (req, res) => {
  try {
    const { code, state, error: oauthError } = req.query;

    if (oauthError) {
      console.error('OAuth provider returned an error response');
      return res.redirect('/?error=oauth_denied');
    }

    if (!code || !state) {
      return res.redirect('/?error=oauth_invalid_response');
    }

    if (!safeEqual(req.cookies?.[STATE_COOKIE], state)) {
      return res.redirect('/?error=oauth_invalid_state');
    }
    res.clearCookie(STATE_COOKIE, STATE_COOKIE_OPTIONS);

    const stateRow = await findHackclubState(state);
    if (!stateRow) {
      return res.redirect('/?error=oauth_invalid_state');
    }

    const stateAge = Date.now() - new Date(stateRow.created_at).getTime();
    if (stateAge > STATE_TTL_MS) {
      await deleteState(state);
      return res.redirect('/?error=oauth_state_expired');
    }

    await deleteState(state);

    const tokenResponse = await requestAccessToken({ code, codeVerifier: stateRow.code_verifier });

    if (!tokenResponse.ok) {
      const errorText = await tokenResponse.text();
      console.error('Token exchange failed:', tokenResponse.status, errorText);
      return res.redirect('/?error=oauth_token_failed');
    }

    const tokenData = await tokenResponse.json();
    const accessToken = tokenData.access_token;

    if (!accessToken) {
      return res.redirect('/?error=oauth_no_token');
    }

    const meResponse = await requestIdentity(accessToken);

    if (!meResponse.ok) {
      console.error('Failed to fetch user info, status:', meResponse.status);
      return res.redirect('/?error=oauth_user_fetch_failed');
    }

    const meData = await meResponse.json();
    const identity = meData.identity || meData;

    const hackclubId = identity.id;
    const email = normalizeEmail(identity.primary_email || identity.email);
    const firstName = identity.first_name || 'User';
    const verificationStatus = identity.verification_status || 'needs_submission';

    if (!hackclubId || !email) {
      return res.redirect('/?error=oauth_missing_data');
    }

    const result = await resolveHackclubUser({
      stateRow,
      hackclubId,
      email,
      firstName,
      verificationStatus,
      loadSessionUser: () => getRequestUser(req)
    });

    if (result.error) {
      return res.redirect(`/?error=${result.error}`);
    }

    if (!result.hasSession) {
      setSessionCookie(res, await createSession(result.user.id, 'hackclub', req), { sameSite: 'lax' });
    }

    res.redirect("/#oauth_success=true");

  } catch (error) {
    console.error('OAuth callback error:', error);
    res.redirect('/?error=oauth_callback_failed');
  }
});

router.get('/status', requireAuth, async (req, res) => {
  const { user } = req;

  res.json({
    success: true,
    data: {
      hackclub_linked: !!user.hackclub_id,
      hackclub_id: user.hackclub_id,
      hackclub_verification_status: user.hackclub_verification_status,
      hackclub_linked_at: user.hackclub_linked_at
    }
  });
});

router.post('/refresh-verification', requireAuth, async (req, res) => {
  const { user } = req;

  const checkResponse = await requestVerificationStatus(user.email);

  if (!checkResponse.ok) {
    throw new BadGateway('Unable to verify status with Hack Club');
  }

  const checkData = await checkResponse.json();
  const newStatus = checkData.result || 'not_found';

  let normalizedStatus = newStatus;
  if (newStatus === 'verified_eligible' || newStatus === 'verified_but_over_18') {
    normalizedStatus = newStatus;
  }

  await updateVerificationStatus(user.id, normalizedStatus);

  res.json({
    success: true,
    data: {
      verification_status: normalizedStatus
    }
  });
});

export default router;
