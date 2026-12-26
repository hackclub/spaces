import express from 'express';
import { requireAuth, getRequestUser } from '../auth/auth.middleware.js';
import { createSession, setSessionCookie } from '../sessions/sessions.service.js';
import { forgetOauthLogin, oauthLoginLimiter } from '../../lib/http/rate-limit.js';
import { normalizeEmail } from '../../lib/validation.js';
import { BadGateway, BadRequest } from '../../lib/errors.js';
import {
  authorizeUrl,
  requestAccessToken,
  requestIdentity,
  checkVerification,
} from '../../integrations/hackclub-auth.js';
import { updateVerificationStatus } from '../users/users.repo.js';
import { createOAuthFlow } from './oauth-flow.js';
import { resolveHackclubUser } from './hackclub.service.js';
import { logger } from '../../lib/logger.js';
import { syncSlackProfile } from '../users/slack-profile.service.js';
import { syncClubMembership } from '../clubs/clubs.service.js';

const router = express.Router();

const flow = createOAuthFlow({ cookie: 'oauth_state', path: '/api/v1/oauth', modes: ['login', 'link'] });

router.get('/hackclub/login', oauthLoginLimiter, async (req, res) => {
  try {
    res.redirect(await flow.start(res, { authorizeUrl, mode: 'login' }));
  } catch (error) {
    logger.error('Error initiating OAuth login', { err: error });
    res.redirect('/?error=oauth_init_failed');
  }
});

router.post('/hackclub/link', requireAuth, async (req, res) => {
  const { user } = req;

  if (user.hackclub_id) {
    throw new BadRequest('Account already linked to Hack Club');
  }

  const url = await flow.start(res, { authorizeUrl, mode: 'link', userId: user.id });

  res.json({ success: true, data: { url } });
});

router.get(['/hackclub/callback', '/callback'], async (req, res) => {
  try {
    const { code, state, error: oauthError } = req.query;

    if (oauthError) {
      logger.error('OAuth provider returned an error response');
      return res.redirect('/?error=oauth_denied');
    }

    if (!code || !state) {
      return res.redirect('/?error=oauth_invalid_response');
    }

    const { stateRow, error } = await flow.complete(req, res);
    if (error) {
      return res.redirect(`/?error=oauth_${error}`);
    }

    const tokenResponse = await requestAccessToken({ code, codeVerifier: stateRow.code_verifier });

    if (!tokenResponse.ok) {
      const errorText = await tokenResponse.text();
      logger.error('Hack Club token exchange failed', { status: tokenResponse.status, body: errorText.slice(0, 200) });
      return res.redirect('/?error=oauth_token_failed');
    }

    const tokenData = await tokenResponse.json();
    const accessToken = tokenData.access_token;

    if (!accessToken) {
      return res.redirect('/?error=oauth_no_token');
    }

    const meResponse = await requestIdentity(accessToken);

    if (!meResponse.ok) {
      logger.error('Failed to fetch Hack Club user info', { status: meResponse.status });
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
      loadSessionUser: () => getRequestUser(req),
    });

    if (result.error) {
      return res.redirect(`/?error=${result.error}`);
    }

    await syncSlackProfile(result.user.id, identity.slack_id);
    await syncClubMembership(result.user.id).catch((err) =>
      logger.error(`Failed to check the club of user ${result.user.id}`, { err }),
    );

    if (stateRow.mode === 'login') {
      await forgetOauthLogin(req).catch((err) => logger.error('Failed to lower a sign-in count', { err }));
    }

    if (!result.hasSession) {
      setSessionCookie(res, await createSession(result.user.id, 'hackclub', req), { sameSite: 'lax' });
    }

    res.redirect('/#oauth_success=true');
  } catch (error) {
    logger.error('OAuth callback error', { err: error });
    res.redirect('/?error=oauth_callback_failed');
  }
});

router.get(['/hackclub/status', '/status'], requireAuth, async (req, res) => {
  const { user } = req;

  res.json({
    success: true,
    data: {
      hackclub_linked: !!user.hackclub_id,
      hackclub_id: user.hackclub_id,
      hackclub_verification_status: user.hackclub_verification_status,
      hackclub_linked_at: user.hackclub_linked_at,
    },
  });
});

router.post(['/hackclub/refresh-verification', '/refresh-verification'], requireAuth, async (req, res) => {
  const { user } = req;

  let status;
  try {
    status = await checkVerification(user.email);
  } catch (error) {
    throw new BadGateway('Unable to verify status with Hack Club', { cause: error });
  }

  await updateVerificationStatus(user.id, status);

  res.json({
    success: true,
    data: {
      verification_status: status,
    },
  });
});

export default router;
