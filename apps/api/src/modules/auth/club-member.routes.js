import express from 'express';
import bcrypt from 'bcrypt';
import { checkMemberStatus, checkLeaderStatus, getOrCreateClubByName, linkUserToClub } from '../clubs/clubs.service.js';
import { checkCode, signUpWithCode, accountData } from './signup.service.js';
import { authLimiter, accountIpLimiter } from '../../lib/http/rate-limit.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, username, newPassword, password, verificationCode } from '../../lib/schemas.js';
import { createSession, setSessionCookie } from '../sessions/sessions.service.js';
import { Forbidden, NotFound, ServiceUnavailable, Unauthorized } from '../../lib/errors.js';
import { findUserByEmail } from '../users/users.repo.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

const SALT_ROUNDS = 12;

router.post(
  '/club-member/signup',
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ email, username, password: newPassword, verificationCode }) }),
  async (req, res) => {
    const { email, username, password, verificationCode } = req.body;

    const codeId = await checkCode(email, verificationCode);

    const { isMember, clubName, failed: memberCheckFailed } = await checkMemberStatus(email);
    const { isLeader, failed: leaderCheckFailed } = await checkLeaderStatus(email);

    if (memberCheckFailed || leaderCheckFailed) {
      throw new ServiceUnavailable("Couldn't check your club membership right now. Please try again in a few minutes.");
    }

    if (isLeader) {
      throw new Forbidden(
        'Club leaders sign in with their Hack Club account. Go back and choose Continue with Hack Club.',
      );
    }

    if (!isMember) {
      throw new Forbidden(
        'No club membership found for this email. You must be a registered club member to sign up with this method.',
      );
    }

    const role = 'member';

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const newUser = await signUpWithCode({ email, username, codeId, passwordHash });

    if (clubName) {
      try {
        const club = await getOrCreateClubByName(clubName);
        if (club) {
          await linkUserToClub(newUser.id, club.id, role, 'member_lookup');
        }
      } catch (clubError) {
        logger.error('Error linking user to club', { err: clubError });
      }
    }

    setSessionCookie(res, await createSession(newUser.id, 'password', req));

    res.status(201).json({
      success: true,
      message: 'Account created successfully',
      data: accountData(newUser, { club_name: clubName, club_role: role }),
    });
  },
);

router.post(
  '/club-member/login',
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ email, password }) }),
  async (req, res) => {
    const { email, password } = req.body;

    const user = await findUserByEmail(email);

    const genericAuthError = 'Invalid email or password';

    if (!user) {
      await bcrypt.hash('dummy-password', SALT_ROUNDS);
      throw new Unauthorized(genericAuthError);
    }

    if (!user.password_hash) {
      throw new Unauthorized(genericAuthError);
    }

    const passwordValid = await bcrypt.compare(password, user.password_hash);
    if (!passwordValid) {
      throw new Unauthorized(genericAuthError);
    }

    setSessionCookie(res, await createSession(user.id, 'password', req));

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: accountData(user),
    });
  },
);

router.post(
  '/club-member/check',
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ email, verificationCode }) }),
  async (req, res) => {
    const { email, verificationCode } = req.body;

    await checkCode(email, verificationCode);

    const existingUser = await findUserByEmail(email);

    if (existingUser) {
      return res.status(200).json({
        success: true,
        data: {
          hasExistingAccount: true,
          hasPasswordAuth: Boolean(existingUser.password_hash),
        },
      });
    }

    const { isMember, failed: memberCheckFailed } = await checkMemberStatus(email);
    const { isLeader, failed: leaderCheckFailed } = await checkLeaderStatus(email);

    if (memberCheckFailed || leaderCheckFailed) {
      throw new ServiceUnavailable("Couldn't check your club membership right now. Please try again in a few minutes.");
    }

    if (!isMember && !isLeader) {
      throw new NotFound('No club membership found for this email');
    }

    res.status(200).json({
      success: true,
      data: {
        hasExistingAccount: false,
        isLeader,
      },
    });
  },
);

export default router;
