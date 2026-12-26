import crypto from 'crypto';
import { hashToken } from '../../lib/crypto.js';
import { applyRoleInvites } from '../roles/role-invites.service.js';
import {
  insertLogin,
  deleteExpiredUserSessions,
  insertSession,
  findSessionUser,
  deleteSessionByToken,
} from './sessions.repo.js';
import { logger } from '../../lib/logger.js';

export { hashToken, findSessionUser };

export const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const recordLogin = async (userId, method) => {
  try {
    await insertLogin(userId, method);
  } catch (err) {
    logger.error(`Failed to record login of user ${userId}`, { err });
  }
};

export const createSession = async (userId, method, req = null) => {
  const token = crypto.randomBytes(32).toString('hex');

  await deleteExpiredUserSessions(userId);

  await insertSession({
    user_id: userId,
    token_hash: hashToken(token),
    expires_at: new Date(Date.now() + SESSION_MAX_AGE),
    method,
    user_agent: (req?.get?.('user-agent') || '').slice(0, 512) || null,
  });

  await recordLogin(userId, method);
  await applyRoleInvites(userId);

  return token;
};

export const deleteSession = async (token) => {
  if (!token) return;
  await deleteSessionByToken(token);
};

export const setSessionCookie = (res, token, { sameSite = 'strict' } = {}) => {
  res.cookie('auth_token', token, {
    httpOnly: true,
    maxAge: SESSION_MAX_AGE,
    sameSite,
    secure: true,
  });
};
