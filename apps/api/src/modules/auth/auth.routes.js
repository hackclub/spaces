import express from 'express';
import { sendEmail } from './verification.service.js';
import { checkCode, useCode, signUpWithCode, accountData } from './signup.service.js';
import {
  sendCodeIpLimiter,
  sendCodeGlobalLimiter,
  authLimiter,
  accountIpLimiter,
  usernameCheckLimiter,
} from '../../lib/http/rate-limit.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, verificationCode, eventCode } from '../../lib/schemas.js';
import { getRequestToken } from './auth.middleware.js';
import { createSession, deleteSession, setSessionCookie } from '../sessions/sessions.service.js';
import { Forbidden, NotFound, ServiceUnavailable } from '../../lib/errors.js';
import { checkLeaderStatus, checkMemberStatus, syncClubMembership } from '../clubs/clubs.service.js';
import { findUserByEmail } from '../users/users.repo.js';
import { findActiveEvent, noteAttendance } from '../events/events.service.js';
import { usernameProblem } from '../users/username.service.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const USE_HACK_CLUB = { code: 'use_hackclub' };

const requireClubMember = async (email) => {
  const [leader, member] = await Promise.all([checkLeaderStatus(email), checkMemberStatus(email)]);
  if (leader.failed || member.failed) {
    throw new ServiceUnavailable("Couldn't check your club right now. Please try again in a few minutes.");
  }
  if (leader.isLeader) {
    throw new Forbidden(
      'Club leaders sign in with Hack Club. Go back and choose Continue with Hack Club.',
      USE_HACK_CLUB,
    );
  }
  if (!member.isMember) {
    throw new Forbidden(
      `Email sign-in is only for club members, and ${email} isn't on a club's member list. Continue with Hack Club instead.`,
      USE_HACK_CLUB,
    );
  }
};

const requireActiveEvent = async (code) => {
  const event = await findActiveEvent(code);
  if (!event) {
    throw new Forbidden("That event code isn't active. Check it with the event's organizers.", {
      code: 'event_inactive',
    });
  }
  return event;
};

const checkAccess = async (email, code) => {
  if (code === undefined) {
    await requireClubMember(email);
    return null;
  }
  return requireActiveEvent(code);
};

const afterSignIn = async (user, event) => {
  if (event) {
    await noteAttendance(event, user.id);
    return 'event';
  }
  await findClub(user.id);
  return 'email';
};

const findClub = (userId) =>
  syncClubMembership(userId).catch((err) => logger.error(`Failed to check the club of user ${userId}`, { err }));

router.post(
  '/username/check',
  usernameCheckLimiter,
  validate({ body: z.object({ username: z.string('Choose a username').max(64) }) }),
  async (req, res) => {
    const problem = await usernameProblem(req.body.username);
    res.status(200).json({
      success: true,
      data: problem ? { available: false, code: problem.code, message: problem.message } : { available: true },
    });
  },
);

router.post('/event', authLimiter, validate({ body: z.object({ code: eventCode }) }), async (req, res) => {
  const event = await requireActiveEvent(req.body.code);
  res.status(200).json({ success: true, data: { name: event.name } });
});

router.post(
  '/send',
  sendCodeIpLimiter,
  sendCodeGlobalLimiter,
  validate({ body: z.object({ email, eventCode: eventCode.optional() }) }),
  async (req, res) => {
    const { email } = req.body;
    if (req.body.eventCode !== undefined) await requireActiveEvent(req.body.eventCode);

    const result = await sendEmail(email);

    res.status(200).json({
      success: true,
      message: 'Verification code sent successfully',
      data: {
        email: result.email,
      },
    });
  },
);

router.post(
  '/signup',
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ email, verificationCode, eventCode: eventCode.optional() }) }),
  async (req, res) => {
    const { email, verificationCode } = req.body;

    const codeId = await checkCode(email, verificationCode);
    const event = await checkAccess(email, req.body.eventCode);
    const newUser = await signUpWithCode({ email, codeId });
    const method = await afterSignIn(newUser, event);
    setSessionCookie(res, await createSession(newUser.id, method, req));

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: accountData(newUser),
    });
  },
);

router.post(
  '/login',
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ email, verificationCode, eventCode: eventCode.optional() }) }),
  async (req, res) => {
    const { email, verificationCode } = req.body;

    const codeId = await checkCode(email, verificationCode);
    const event = await checkAccess(email, req.body.eventCode);
    const user = await findUserByEmail(email);
    if (!user) {
      throw new NotFound('No account uses this email yet. Choose a username to create one.');
    }
    await useCode(codeId);
    const method = await afterSignIn(user, event);

    setSessionCookie(res, await createSession(user.id, method, req));

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: accountData(user),
    });
  },
);

router.post('/signout', async (req, res) => {
  try {
    const authorization = getRequestToken(req);

    if (authorization) {
      await deleteSession(authorization);
    }
  } catch (error) {
    logger.error('Error in /signout route', { err: error });
  }

  res.clearCookie('auth_token');
  res.status(200).json({
    success: true,
    message: 'Sign out successful',
  });
});

export default router;
