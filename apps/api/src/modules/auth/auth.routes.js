import express from 'express';
import { sendEmail } from './verification.service.js';
import { checkCode, useCode, signUpWithCode, accountData } from './signup.service.js';
import { sendCodeIpLimiter, sendCodeGlobalLimiter, authLimiter, accountIpLimiter } from '../../lib/http/rate-limit.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, username, verificationCode } from '../../lib/schemas.js';
import { getRequestToken } from './auth.middleware.js';
import { createSession, deleteSession, setSessionCookie } from '../sessions/sessions.service.js';
import { NotFound } from '../../lib/errors.js';
import { findUserByEmail } from '../users/users.repo.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

router.post(
  '/send',
  sendCodeIpLimiter,
  sendCodeGlobalLimiter,
  validate({ body: z.object({ email }) }),
  async (req, res) => {
    const { email } = req.body;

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
  validate({ body: z.object({ email, username, verificationCode }) }),
  async (req, res) => {
    const { email, username, verificationCode } = req.body;

    const codeId = await checkCode(email, verificationCode);
    const newUser = await signUpWithCode({ email, username, codeId });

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
  validate({ body: z.object({ email, verificationCode }) }),
  async (req, res) => {
    const { email, verificationCode } = req.body;

    const codeId = await checkCode(email, verificationCode);

    const user = await findUserByEmail(email);

    if (!user) {
      throw new NotFound('No account uses this email yet. Choose a username to create one.');
    }

    await useCode(codeId);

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
