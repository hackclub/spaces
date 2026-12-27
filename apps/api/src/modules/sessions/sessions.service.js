import crypto from 'crypto';
import { hashToken } from '../../lib/crypto.js';
import { requireNotSuspended } from '../suspensions/suspensions.service.js';
import { applyRoleInvites } from '../roles/role-invites.service.js';
import { spaceEndUrl, spaceVisitor } from '../../lib/space-tickets.js';
import { httpRequest } from '../../lib/http-client.js';
import { writeSessionCookie } from '../../lib/http/cookies.js';
import {
  insertLogin,
  deleteExpiredUserSessions,
  insertSession,
  findSessionUser,
  deleteSessionByToken,
  listOpenSpaces,
} from './sessions.repo.js';
import { logger } from '../../lib/logger.js';

export { hashToken, findSessionUser };

export const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const CLOSE_SPACE_TIMEOUT_MS = 3000;

const recordLogin = async (userId, method) => {
  try {
    await insertLogin(userId, method);
  } catch (err) {
    logger.error(`Failed to record login of user ${userId}`, { err });
  }
};

export const createSession = async (userId, method, req = null) => {
  await requireNotSuspended(userId);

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
  await applyRoleInvites(userId, { staffRoles: method === 'hackclub' });

  return token;
};

export const spaceVisitorFor = (req) => (req.authToken ? spaceVisitor(hashToken(req.authToken)) : null);

const closeSpaces = async (sessions) => {
  for (const [userId, ended] of Map.groupBy(sessions, (session) => session.user_id)) {
    const visitors = ended.map((session) => spaceVisitor(session.token_hash));
    await Promise.all(
      (await listOpenSpaces(userId)).map(async (space) => {
        try {
          const response = await httpRequest(spaceEndUrl(space.access_url, space.run_secret, visitors), {
            method: 'POST',
            redirect: 'manual',
            timeoutMs: CLOSE_SPACE_TIMEOUT_MS,
          });
          await response.body?.cancel();
          if (response.status !== 204) throw new Error(`The space answered ${response.status}`);
        } catch (err) {
          logger.warn(`Could not close space ${space.id} after a sign-out`, { err });
        }
      }),
    );
  }
};

export const endSessions = async (deletion) => {
  const sessions = await deletion;
  await closeSpaces(sessions).catch((err) => logger.error('Failed to close spaces after a sign-out', { err }));
  return sessions.length;
};

export const deleteSession = async (token) => {
  if (!token) return;
  await endSessions(deleteSessionByToken(token));
};

export const setSessionCookie = (res, token, { sameSite = 'strict' } = {}) => {
  writeSessionCookie(res, token, { maxAge: SESSION_MAX_AGE, sameSite });
};
