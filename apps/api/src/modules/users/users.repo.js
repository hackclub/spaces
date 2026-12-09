import pg from '../../lib/db.js';
import { Conflict } from '../../lib/errors.js';

export const NEW_USER_FIELDS = [
  'id',
  'email',
  'username',
  'hackatime_api_key',
  'hackclub_id',
  'hackclub_verification_status',
];

export const findUserById = (id) => pg('users').where({ id }).first();

export const findUserByEmail = (email) => pg('users').where('email', email).whereNotNull('email_verified_at').first();

export const findUnverifiedUsersByEmail = (email) =>
  pg('users').where({ email }).whereNull('email_verified_at').orderBy('id');

export const findUserByUsername = (username) =>
  pg('users')
    .whereRaw('lower(username) = ?', [String(username).trim().toLowerCase()])
    .first();

export const findOtherUserByEmail = (email, userId) =>
  pg('users').where({ email }).whereNotNull('email_verified_at').whereNot({ id: userId }).first();

export const findUserByHackclubId = (hackclubId) => pg('users').where({ hackclub_id: hackclubId }).first();

export const findOtherUserByHackclubId = (hackclubId, userId) =>
  pg('users').where({ hackclub_id: hackclubId }).whereNot({ id: userId }).first();

export const insertUser = (fields) =>
  pg('users')
    .insert(fields)
    .returning(NEW_USER_FIELDS)
    .catch((error) => {
      if (error.code === '23505') throw new Conflict('Email or username already exists', { cause: error });
      throw error;
    });

export const updateUser = (id, updates) => pg('users').where({ id }).update(updates);

export const updateVerificationStatus = (userId, status) =>
  pg('users').where({ id: userId }).update({
    hackclub_verification_status: status,
    hackclub_last_checked_at: new Date(),
  });

export const markHackatimePromptAnswered = (userId) =>
  pg('users')
    .where({ id: userId })
    .whereNull('hackatime_prompt_answered_at')
    .update({ hackatime_prompt_answered_at: new Date() });

/** @returns {Promise<{ spaces: number, running: number }>} */
export const countUserSpaces = (userId) =>
  pg('spaces')
    .where('user_id', userId)
    .first(pg.raw('count(*)::int as spaces'), pg.raw('count(*) filter (where running)::int as running'));
