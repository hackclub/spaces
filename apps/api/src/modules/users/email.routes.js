import express from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { sendEmail } from '../auth/verification.service.js';
import { checkCode, useCode } from '../auth/signup.service.js';
import { sendCodeIpLimiter, sendCodeGlobalLimiter, authLimiter } from '../../lib/http/rate-limit.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, verificationCode } from '../../lib/schemas.js';
import { normalizeEmail } from '../../lib/validation.js';
import { Conflict } from '../../lib/errors.js';
import { findOtherUserByEmail, findUserById, updateUser } from './users.repo.js';

const router = express.Router();

const ALREADY_VERIFIED = { code: 'email_already_verified' };
const TAKEN_MESSAGE =
  'Another account already uses this email. Use your own email, or sign in to that account instead.';

const requireUnverified = (user) => {
  if (user.email_verified_at) {
    throw new Conflict('Your email is already verified.', ALREADY_VERIFIED);
  }
};

const requireFree = async (address, userId) => {
  if (await findOtherUserByEmail(address, userId)) {
    throw new Conflict(TAKEN_MESSAGE, { code: 'email_taken' });
  }
};

const emailState = (user) => ({ email: user.email, email_verified: Boolean(user.email_verified_at) });

router.patch('/me/email', requireAuth, validate({ body: z.object({ email }) }), async (req, res) => {
  requireUnverified(req.user);
  const address = normalizeEmail(req.body.email);
  await requireFree(address, req.user.id);
  await updateUser(req.user.id, { email: address });
  res.status(200).json({ success: true, message: 'Email changed', data: emailState(await findUserById(req.user.id)) });
});

router.post('/me/email/send', requireAuth, sendCodeIpLimiter, sendCodeGlobalLimiter, async (req, res) => {
  requireUnverified(req.user);
  await requireFree(req.user.email, req.user.id);
  await sendEmail(req.user.email);
  res.status(200).json({ success: true, message: 'Verification code sent', data: emailState(req.user) });
});

router.post(
  '/me/email/verify',
  requireAuth,
  authLimiter,
  validate({ body: z.object({ verificationCode }) }),
  async (req, res) => {
    requireUnverified(req.user);
    const codeId = await checkCode(req.user.email, req.body.verificationCode);
    await requireFree(req.user.email, req.user.id);
    await useCode(codeId);
    await updateUser(req.user.id, { email_verified_at: new Date() }).catch((error) => {
      if (error.code === '23505') throw new Conflict(TAKEN_MESSAGE, { code: 'email_taken', cause: error });
      throw error;
    });
    res
      .status(200)
      .json({ success: true, message: 'Email verified', data: emailState(await findUserById(req.user.id)) });
  },
);

export default router;
