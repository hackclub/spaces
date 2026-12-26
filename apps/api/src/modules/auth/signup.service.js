import { verifyCode, consumeCode } from './verification.service.js';
import { BadRequest, Conflict, Forbidden } from '../../lib/errors.js';
import { findUserByEmail } from '../users/users.repo.js';
import { placeholderUsername } from '../users/username.service.js';
import { createUser } from '../users/users.service.js';
import { isStaff } from '../roles/permissions.service.js';

const INVALID_CODE = 'Invalid or expired verification code';

export const USE_HACK_CLUB = { code: 'use_hackclub' };

export const requireEmailSignIn = async (user) => {
  if (user && (await isStaff(user))) {
    throw new Forbidden('This account can only sign in with HCA, not with an emailed code.', USE_HACK_CLUB);
  }
};

export const checkCode = async (email, code) => {
  const codeId = await verifyCode(email, code);
  if (!codeId) {
    throw new BadRequest(INVALID_CODE);
  }
  return codeId;
};

export const useCode = async (codeId) => {
  if (!(await consumeCode(codeId))) {
    throw new BadRequest(INVALID_CODE);
  }
};

export const signUpWithCode = async ({ email, codeId }) => {
  if (await findUserByEmail(email)) {
    throw new Conflict('Email already registered');
  }

  await useCode(codeId);

  return createUser({ email, username: await placeholderUsername(email.split('@')[0]) });
};

export const accountData = (user, extra = {}) => ({
  id: user.id,
  email: user.email,
  username: user.username,
  has_hackatime_key: Boolean(user.hackatime_api_key),
  hackclub_id: user.hackclub_id,
  hackclub_verification_status: user.hackclub_verification_status,
  ...extra,
});
