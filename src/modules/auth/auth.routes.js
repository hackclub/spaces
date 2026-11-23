import express from 'express';
import { sendEmail, verifyCode, consumeCode } from './verification.service.js';
import { sendCodeIpLimiter, sendCodeGlobalLimiter, authLimiter, accountIpLimiter } from '../../lib/http/rate-limit.js';
import { validate } from '../../lib/http/validate.js';
import { z, email, username, verificationCode } from '../../lib/schemas.js';
import { getRequestToken } from './auth.middleware.js';
import { createSession, deleteSession, setSessionCookie } from '../sessions/sessions.service.js';
import { BadRequest, Conflict, NotFound } from '../../lib/errors.js';
import { findUserByEmail, findUserByEmailOrUsername, insertUser } from '../users/users.repo.js';

const router = express.Router();

router.post('/send', sendCodeIpLimiter, sendCodeGlobalLimiter, validate({ body: z.object({ email }) }), async (req, res) => {
  const { email } = req.body;

  const result = await sendEmail(email);

  res.status(200).json({
    success: true,
    message: 'Verification code sent successfully',
    data: {
      email: result.email,
    }
  });
});

router.post('/signup', accountIpLimiter, authLimiter, validate({ body: z.object({ email, username, verificationCode }) }), async (req, res) => {
  const { email, username, verificationCode } = req.body;

  const codeId = await verifyCode(email, verificationCode);
  if (!codeId) {
    throw new BadRequest('Invalid or expired verification code');
  }

  const existingUser = await findUserByEmailOrUsername(email, username);

  if (existingUser) {
    throw new Conflict(existingUser.email === email ? 'Email already registered' : 'Username already taken');
  }

  if (!(await consumeCode(codeId))) {
    throw new BadRequest('Invalid or expired verification code');
  }

  const [newUser] = await insertUser({
    email,
    username,
    max_spaces: 3,
    is_admin: false
  });

  setSessionCookie(res, await createSession(newUser.id, 'email', req));

  res.status(201).json({
    success: true,
    message: 'User created successfully',
    data: {
      id: newUser.id,
      email: newUser.email,
      username: newUser.username,
      is_admin: newUser.is_admin,
      hackatime_api_key: newUser.hackatime_api_key,
      hackclub_id: newUser.hackclub_id,
      hackclub_verification_status: newUser.hackclub_verification_status
    }
  });
});

router.post('/login', accountIpLimiter, authLimiter, validate({ body: z.object({ email, verificationCode }) }), async (req, res) => {
  const { email, verificationCode } = req.body;

  const codeId = await verifyCode(email, verificationCode);
  if (!codeId) {
    throw new BadRequest('Invalid or expired verification code');
  }

  const user = await findUserByEmail(email);

  if (!user) {
    throw new NotFound('No account uses this email yet. Choose a username to create one.');
  }

  if (!(await consumeCode(codeId))) {
    throw new BadRequest('Invalid or expired verification code');
  }

  setSessionCookie(res, await createSession(user.id, 'email', req));

  res.status(200).json({
    success: true,
    message: 'Login successful',
    data: {
      email: user.email,
      username: user.username,
      is_admin: user.is_admin,
      hackatime_api_key: user.hackatime_api_key,
      hackclub_id: user.hackclub_id,
      hackclub_verification_status: user.hackclub_verification_status
    }
  });
});

router.post('/signout', async (req, res) => {
  try {
    const authorization = getRequestToken(req);

    if (authorization) {
      await deleteSession(authorization);
    }
  } catch (error) {
    console.error('Error in /signout route:', error);
  }

  res.clearCookie('auth_token');
  res.status(200).json({
    success: true,
    message: 'Sign out successful'
  });
});

export default router;
