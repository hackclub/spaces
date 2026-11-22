import express from 'express';
import { sendEmail, verifyCode, consumeCode } from './verification.service.js';
import { sendCodeIpLimiter, sendCodeGlobalLimiter, authLimiter, accountIpLimiter } from '../../lib/http/rate-limit.js';
import { validateEmail, validateUsername } from '../../lib/validation.js';
import { getRequestToken } from './auth.middleware.js';
import { createSession, deleteSession, setSessionCookie } from '../sessions/sessions.service.js';
import { BadRequest, Conflict, NotFound } from '../../lib/errors.js';
import { findUserByEmail, findUserByEmailOrUsername, insertUser } from '../users/users.repo.js';

const router = express.Router();

router.get('/send', (req, res) => {
  res.status(200).json({
    message: 'Use Post to /send to send verification code',
  });
});

router.post('/send', sendCodeIpLimiter, sendCodeGlobalLimiter, async (req, res) => {
  const { email: rawEmail } = req.body;

  const emailValidation = validateEmail(rawEmail);
  if (!emailValidation.valid) {
    throw new BadRequest(emailValidation.message);
  }
  const email = emailValidation.normalized;

  const result = await sendEmail(email);

  res.status(200).json({
    success: true,
    message: 'Verification code sent successfully',
    data: {
      email: result.email,
    }
  });
});

router.post('/signup', accountIpLimiter, authLimiter, async (req, res) => {
  const { email: rawEmail, username: rawUsername, verificationCode } = req.body;

  const emailValidation = validateEmail(rawEmail);
  if (!emailValidation.valid) {
    throw new BadRequest(emailValidation.message);
  }
  const email = emailValidation.normalized;

  const usernameValidation = validateUsername(rawUsername);
  if (!usernameValidation.valid) {
    throw new BadRequest(usernameValidation.message);
  }
  const username = usernameValidation.normalized;

  if (!verificationCode) {
    throw new BadRequest('Verification code is required');
  }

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

router.post('/login', accountIpLimiter, authLimiter, async (req, res) => {
  const { email: rawEmail, verificationCode } = req.body;

  const emailValidation = validateEmail(rawEmail);
  if (!emailValidation.valid) {
    throw new BadRequest(emailValidation.message);
  }
  const email = emailValidation.normalized;

  if (!verificationCode) {
    throw new BadRequest('Verification code is required');
  }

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
