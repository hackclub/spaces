import express from 'express';
import { sendEmail } from './verification.service.js';
import { warnWhenNearlyUsed } from './sign-in-emails.service.js';
import {
  USE_HACK_CLUB,
  accountData,
  checkCode,
  requireEmailSignIn,
  signUpWithCode,
  useCode,
} from './signup.service.js';
import {
  sendCodeGlobalLimiter,
  authLimiter,
  accountIpLimiter,
  usernameCheckLimiter,
} from '../../lib/http/rate-limit.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, verificationCode, eventCode, eventHold } from '../../lib/schemas.js';
import { maskSignInEmail, normalizeEmail } from '../../lib/validation.js';
import { getRequestToken, getRequestUser } from './auth.middleware.js';
import { clearSessionCookie } from '../../lib/http/cookies.js';
import { createSession, deleteSession, setSessionCookie } from '../sessions/sessions.service.js';
import { BadRequest, Forbidden, NotFound, ServiceUnavailable } from '../../lib/errors.js';
import { checkLeaderStatus, checkMemberStatus, syncClubMembership } from '../clubs/clubs.service.js';
import { findUserByEmail, findUserByUsername } from '../users/users.repo.js';
import { requireNotBlocked, requireNotSuspended } from '../suspensions/suspensions.service.js';
import { holdSpot, requireOpenEvent } from '../events/events.service.js';
import {
  eventCheckLimiter,
  eventCodeGuessLimiter,
  eventSendLimiter,
  sendCodeIpLimiterOutsideEvents,
} from '../events/event-limits.js';
import { usernameProblem } from '../users/username.service.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const identifier = z
  .string('Enter your email or username')
  .trim()
  .min(1, 'Enter your email or username')
  .max(254, 'Enter your email or username');

const requireClubMember = async (address) => {
  const [leader, member] = await Promise.all([checkLeaderStatus(address), checkMemberStatus(address)]);
  if (leader.failed || member.failed) {
    throw new ServiceUnavailable("Couldn't check your club right now. Please try again in a few minutes.");
  }
  if (leader.isLeader) {
    throw new Forbidden('Club leaders sign in with HCA. Go back and choose Continue with HCA.', USE_HACK_CLUB);
  }
  if (!member.isMember) {
    throw new Forbidden(
      `Email sign-up is only for club members, and ${address} isn't on a club's member list. Continue with HCA instead.`,
      USE_HACK_CLUB,
    );
  }
};

const findClub = (userId) =>
  syncClubMembership(userId).catch((err) => logger.error(`Failed to check the club of user ${userId}`, { err }));

const resolveIdentifier = async (value) => {
  if (value.includes('@')) {
    const address = email.safeParse(value);
    if (!address.success) throw new BadRequest("That email doesn't look right.", { code: 'email_invalid' });
    return { email: normalizeEmail(address.data), byUsername: false };
  }
  const user = await findUserByUsername(value);
  if (!user) {
    throw new NotFound('No account uses that username. Check the spelling, or sign in with your email.', {
      code: 'username_not_found',
    });
  }
  return { email: user.email, byUsername: true, user };
};

router.post(
  '/username/check',
  async (req, res, next) => {
    req.user = (await getRequestUser(req)) ?? undefined;
    next();
  },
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

router.post(
  '/event',
  validate({ body: z.object({ code: eventCode, reserve: z.boolean().optional(), hold: eventHold }) }),
  eventCodeGuessLimiter,
  eventCheckLimiter,
  async (req, res) => {
    if (!req.body.reserve) {
      const event = await requireOpenEvent(req.body.code);
      return res.status(200).json({ success: true, data: { name: event.name, hold: null } });
    }
    const { event, hold } = await holdSpot(req.body.code, req.body.hold);
    res.status(200).json({ success: true, data: { name: event.name, hold } });
  },
);

router.post(
  '/send',
  validate({ body: z.object({ identifier, event: eventCode.optional() }) }),
  sendCodeIpLimiterOutsideEvents,
  eventSendLimiter,
  sendCodeGlobalLimiter,
  async (req, res) => {
    await warnWhenNearlyUsed(req.rateLimit);
    const target = await resolveIdentifier(req.body.identifier);
    await requireEmailSignIn(target.user ?? (await findUserByEmail(target.email)));
    const result = await sendEmail(target.email);

    res.status(200).json({
      success: true,
      message: 'Verification code sent successfully',
      data: target.byUsername ? { masked_email: maskSignInEmail(result.email) } : { email: result.email },
    });
  },
);

router.post(
  '/signup',
  validate({ body: z.object({ email, verificationCode }) }),
  accountIpLimiter,
  authLimiter('email'),
  async (req, res) => {
    const { email: address, verificationCode: code } = req.body;

    const codeId = await checkCode(address, code);
    await requireNotBlocked({ email: address });
    await requireClubMember(address);
    const newUser = await signUpWithCode({ email: address, codeId });
    await findClub(newUser.id);
    setSessionCookie(res, await createSession(newUser.id, 'email', req));

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: accountData(newUser),
    });
  },
);

router.post(
  '/login',
  validate({ body: z.object({ identifier, verificationCode }) }),
  accountIpLimiter,
  authLimiter('identifier'),
  async (req, res) => {
    const target = await resolveIdentifier(req.body.identifier);

    const codeId = await checkCode(target.email, req.body.verificationCode);
    const user = target.user ?? (await findUserByEmail(target.email));
    if (!user) {
      throw new NotFound('No account uses this email yet.', { code: 'no_account' });
    }
    await requireNotSuspended(user.id);
    await requireEmailSignIn(user);
    await useCode(codeId);
    await findClub(user.id);

    setSessionCookie(res, await createSession(user.id, 'email', req));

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

  clearSessionCookie(res);
  res.status(200).json({
    success: true,
    message: 'Sign out successful',
  });
});

export default router;
