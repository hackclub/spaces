import { verifyCode, consumeCode } from './verification.service.js';
import { BadRequest, Conflict } from '../../lib/errors.js';
import { findUserByEmailOrUsername } from '../users/users.repo.js';
import { createUser } from '../users/users.service.js';

const INVALID_CODE = 'Invalid or expired verification code';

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

export const signUpWithCode = async ({ email, username, codeId, passwordHash = null }) => {
  const existingUser = await findUserByEmailOrUsername(email, username);
  if (existingUser) {
    throw new Conflict(existingUser.email === email ? 'Email already registered' : 'Username already taken');
  }

  await useCode(codeId);

  return createUser({ email, username, passwordHash });
};

export const accountData = (user, extra = {}) => ({
  id: user.id,
  email: user.email,
  username: user.username,
  is_admin: user.is_admin,
  has_hackatime_key: Boolean(user.hackatime_api_key),
  hackclub_id: user.hackclub_id,
  hackclub_verification_status: user.hackclub_verification_status,
  ...extra
});
