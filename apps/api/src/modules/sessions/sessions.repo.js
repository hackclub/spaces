import pg from '../../lib/db.js';
import { hashToken } from '../../lib/crypto.js';

const ENDED = ['user_id', 'token_hash'];

export const insertLogin = (userId, method) => pg('logins').insert({ user_id: userId, method });

export const deleteExpiredUserSessions = (userId) =>
  pg('sessions').where('user_id', userId).where('expires_at', '<', new Date()).delete();

export const insertSession = (session) => pg('sessions').insert(session);

const sessionUsers = (token) =>
  pg('users')
    .join('sessions', 'sessions.user_id', 'users.id')
    .where('sessions.token_hash', hashToken(token))
    .where('sessions.expires_at', '>', new Date())
    .whereNull('users.suspended_at')
    .select('users.*')
    .limit(1);

export const findSessionUser = async (token) => {
  if (!token) return null;
  const [user] = await sessionUsers(token);
  return user;
};

export const countHitAndFindSessionUser = async (hitQuery, token) => {
  const { rows } = await pg.raw(
    `
    with hit as (?), found as (?)
    select hit.hits as rate_limit_hits, hit.reset_at as rate_limit_reset_at, found.*
    from hit left join found on true
  `,
    [hitQuery, sessionUsers(token)],
  );
  const { rate_limit_hits: hits, rate_limit_reset_at: reset_at, ...user } = rows[0];
  return { hit: { hits, reset_at }, user: user.id === null ? null : user };
};

export const deleteSessionByToken = (token) =>
  pg('sessions').where('token_hash', hashToken(token)).delete().returning(ENDED);

export const listUserSessions = (userId) =>
  pg('sessions')
    .where('user_id', userId)
    .where('expires_at', '>', new Date())
    .orderBy('created_at', 'desc')
    .select('id', 'token_hash', 'method', 'user_agent', 'created_at', 'expires_at');

export const findUserSession = (userId, sessionId) =>
  pg('sessions').where({ id: sessionId, user_id: userId }).first('token_hash');

export const deleteUserSession = (userId, sessionId) =>
  pg('sessions').where({ user_id: userId, id: sessionId }).delete().returning(ENDED);

export const deleteOtherSessions = (userId, token) =>
  pg('sessions').where('user_id', userId).whereNot('token_hash', hashToken(token)).delete().returning(ENDED);

export const deleteAllUserSessions = (userId) => pg('sessions').where('user_id', userId).delete().returning(ENDED);

export const listOpenSpaces = (userId) =>
  pg('spaces')
    .where({ user_id: userId, running: true, ticket_login: true })
    .whereNotNull('access_url')
    .whereNotNull('run_secret')
    .select('id', 'access_url', 'run_secret');

export const deleteExpiredSessions = () => pg('sessions').where('expires_at', '<', new Date()).delete();
