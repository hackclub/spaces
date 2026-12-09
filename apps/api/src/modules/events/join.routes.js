import express from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { accountData } from '../auth/signup.service.js';
import { accountIpLimiter, authLimiter } from '../../lib/http/rate-limit.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, eventCode } from '../../lib/schemas.js';
import { normalizeEmail } from '../../lib/validation.js';
import { Conflict } from '../../lib/errors.js';
import { createSession, setSessionCookie } from '../sessions/sessions.service.js';
import { findUserByEmail } from '../users/users.repo.js';
import { createUser } from '../users/users.service.js';
import { requireUsableUsername, USERNAME_TAKEN } from '../users/username.service.js';
import { spaceAccess } from '../spaces/access.service.js';
import { noteAttendance, requireOpenEvent } from './events.service.js';
import { claimAccount } from './access-end.service.js';

const router = express.Router();

router.post(
  '/event/join',
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ code: eventCode, username: z.string('Choose a username').max(64), email }) }),
  async (req, res) => {
    const event = await requireOpenEvent(req.body.code);
    const username = await requireUsableUsername(req.body.username);
    const address = normalizeEmail(req.body.email);
    if (await findUserByEmail(address)) {
      throw new Conflict(
        'That email already has a Spaces account. Sign in to it, then add the event code from your dashboard.',
        { code: 'email_has_account' },
      );
    }

    const user = await createUser({ email: address, username, usernameChosen: true, emailVerified: false }).catch(
      (error) => {
        if (error.status === 409) throw new Conflict(USERNAME_TAKEN, { code: 'username_taken', cause: error });
        throw error;
      },
    );
    await noteAttendance(event, user.id);
    setSessionCookie(res, await createSession(user.id, 'event', req));

    res.status(201).json({
      success: true,
      message: `Welcome to ${event.name}`,
      data: { ...accountData(user), event: { name: event.name } },
    });
  },
);

router.post(
  '/claim',
  accountIpLimiter,
  authLimiter,
  validate({ body: z.object({ token: z.string('Missing link').trim().min(1, 'Missing link').max(128) }) }),
  async (req, res) => {
    const user = await claimAccount(req.body.token);
    setSessionCookie(res, await createSession(user.id, 'email', req));
    res.status(200).json({ success: true, message: 'Your account is yours to keep', data: accountData(user) });
  },
);

router.post(
  '/me/event',
  requireAuth,
  authLimiter,
  validate({ body: z.object({ code: eventCode }) }),
  async (req, res) => {
    const event = await requireOpenEvent(req.body.code, req.user.id);
    await noteAttendance(event, req.user.id);
    res.status(200).json({
      success: true,
      message: `You're in for ${event.name}`,
      data: { event: { name: event.name }, access: await spaceAccess(req.user) },
    });
  },
);

export default router;
