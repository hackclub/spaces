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
import { maskSignInEmail, normalizeEmail } from '../../lib/validation.js';
import { getRequestToken } from './auth.middleware.js';
import { createSession, deleteSession, setSessionCookie } from '../sessions/sessions.service.js';
import { BadRequest, Conflict, Forbidden, NotFound, ServiceUnavailable } from '../../lib/errors.js';
import { checkLeaderStatus, checkMemberStatus, syncClubMembership } from '../clubs/clubs.service.js';
import { findUserByEmail, findUserByUsername, findUnverifiedUsersByEmail, updateUser } from '../users/users.repo.js';
import { findActiveEvent } from '../events/events.service.js';
import { usernameProblem } from '../users/username.service.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const USE_HACK_CLUB = { code: 'use_hackclub' };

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
    throw new Forbidden(
      'Club leaders sign in with Hack Club. Go back and choose Continue with Hack Club.',
      USE_HACK_CLUB,
    );
  }
  if (!member.isMember) {
    throw new Forbidden(
      `Email sign-up is only for club members, and ${address} isn't on a club's member list. Continue with Hack Club instead.`,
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
  if (!user.email_verified_at) {
    throw new Conflict(
      "This account's email isn't verified yet, so we can't send it a code. Use the device you signed up on, where you're still signed in.",
      { code: 'email_not_verified' },
    );
  }
  return { email: user.email, byUsername: true, user };
};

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
  validate({ body: z.object({ identifier }) }),
  async (req, res) => {
    const target = await resolveIdentifier(req.body.identifier);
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
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ email, verificationCode }) }),
  async (req, res) => {
    const { email: address, verificationCode: code } = req.body;

    const codeId = await checkCode(address, code);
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
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ identifier, verificationCode }) }),
  async (req, res) => {
    const target = await resolveIdentifier(req.body.identifier);

    const codeId = await checkCode(target.email, req.body.verificationCode);
    let user = target.user ?? (await findUserByEmail(target.email));
    if (!user) {
      const unverified = await findUnverifiedUsersByEmail(target.email);
      if (unverified.length > 1) {
        throw new Conflict(
          "More than one account was made with this email at an event, so we can't tell which one is yours. Ask the event's organizers for help.",
          { code: 'email_ambiguous' },
        );
      }
      if (!unverified.length) {
        throw new NotFound('No account uses this email yet.', { code: 'no_account' });
      }
      [user] = unverified;
    }
    await useCode(codeId);
    if (!user.email_verified_at) {
      await updateUser(user.id, { email_verified_at: new Date() });
    }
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

  res.clearCookie('auth_token');
  res.status(200).json({
    success: true,
    message: 'Sign out successful',
  });
});

export default router;
