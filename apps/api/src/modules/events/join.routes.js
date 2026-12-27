import express from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { accountData, checkCode, requireEmailSignIn, useCode } from '../auth/signup.service.js';
import { authLimiter } from '../../lib/http/rate-limit.js';
import {
  accountIpLimiterOutsideEvents,
  eventAddLimiter,
  eventCodeGuessLimiter,
  eventJoinLimiter,
} from './event-limits.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, eventCode, eventHold, verificationCode } from '../../lib/schemas.js';
import { normalizeEmail } from '../../lib/validation.js';
import { createSession, setSessionCookie } from '../sessions/sessions.service.js';
import { findUserByEmail } from '../users/users.repo.js';
import { createUser } from '../users/users.service.js';
import { placeholderUsername } from '../users/username.service.js';
import { requireNotBlocked, requireNotSuspended } from '../suspensions/suspensions.service.js';
import { spaceAccess } from '../spaces/access.service.js';
import { admitToEvent, requireOpenEvent } from './events.service.js';

const router = express.Router();

router.post(
  '/event/join',
  validate({ body: z.object({ code: eventCode, email, verificationCode, hold: eventHold }) }),
  accountIpLimiterOutsideEvents,
  eventJoinLimiter,
  authLimiter('email'),
  async (req, res) => {
    const address = normalizeEmail(req.body.email);
    const codeId = await checkCode(address, req.body.verificationCode);
    const existing = await findUserByEmail(address);
    await (existing ? requireNotSuspended(existing.id) : requireNotBlocked({ email: address }));
    await requireEmailSignIn(existing);
    const person = existing ?? { email: address };
    const event = await requireOpenEvent(req.body.code, { person, hold: req.body.hold });

    await useCode(codeId);
    const username = existing ? null : await placeholderUsername(address.split('@')[0]);
    const user = await admitToEvent(event, {
      person,
      hold: req.body.hold,
      makeUser: (db) => createUser({ email: address, username, db }),
    });
    setSessionCookie(res, await createSession(user.id, existing ? 'email' : 'event', req));

    res.status(existing ? 200 : 201).json({
      success: true,
      message: `Welcome to ${event.name}`,
      data: { ...accountData(user), event: { name: event.name }, new_account: !existing },
    });
  },
);

router.post(
  '/me/event',
  requireAuth,
  validate({ body: z.object({ code: eventCode }) }),
  eventCodeGuessLimiter,
  eventAddLimiter,
  async (req, res) => {
    const event = await requireOpenEvent(req.body.code, { person: req.user });
    await admitToEvent(event, { person: req.user });
    res.status(200).json({
      success: true,
      message: `You're in for ${event.name}`,
      data: { event: { name: event.name }, access: await spaceAccess(req.user) },
    });
  },
);

export default router;
