import crypto from 'crypto';
import pg from '../../lib/db.js';
import { BadRequest, Conflict, Forbidden } from '../../lib/errors.js';

export const USERNAME_RULES = 'Usernames are 3 to 24 characters: letters, numbers, _ and -.';
export const USERNAME_TAKEN = 'That username is taken. Try another one.';
export const USERNAME_UNAVAILABLE = "That username isn't available. Try another one.";
export const USERNAME_LOCKED = "You've already changed your username once, so it can't change again.";

const FORMAT = /^[A-Za-z0-9_-]{3,24}$/;

const RESERVED = new Set([
  'admin',
  'administrator',
  'anonymous',
  'api',
  'everyone',
  'help',
  'mod',
  'moderator',
  'null',
  'official',
  'orpheus',
  'owner',
  'root',
  'security',
  'spaces',
  'staff',
  'support',
  'system',
  'team',
  'undefined',
  'www',
]);

const normalize = (name) => String(name ?? '').trim();

const isReservedWord = (lower) =>
  RESERVED.has(lower) || lower.replace(/[_-]/g, '').startsWith('hackclub') || lower.startsWith('admin');

export const usernameProblem = async (name, { userId = null } = {}) => {
  const value = normalize(name);
  if (!FORMAT.test(value)) return { code: 'username_invalid', message: USERNAME_RULES };
  const lower = value.toLowerCase();
  if (isReservedWord(lower)) return { code: 'username_unavailable', message: USERNAME_UNAVAILABLE };

  const taken = await pg('users')
    .whereRaw('lower(username) = ?', [lower])
    .modify((query) => userId && query.whereNot('id', userId))
    .first('id');
  if (taken) return { code: 'username_taken', message: USERNAME_TAKEN };

  const reserved = await pg('reserved_usernames')
    .where('name_lower', lower)
    .modify((query) => userId && query.where((inner) => inner.whereNull('user_id').orWhereNot('user_id', userId)))
    .first('name_lower');
  if (reserved) return { code: 'username_taken', message: USERNAME_TAKEN };

  return null;
};

export const requireUsableUsername = async (name, options) => {
  const problem = await usernameProblem(name, options);
  if (!problem) return normalize(name);
  const Failure = problem.code === 'username_invalid' ? BadRequest : Conflict;
  throw new Failure(problem.message, { code: problem.code });
};

export const placeholderUsername = async (base) => {
  let stem = String(base ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14);
  if (stem.length < 3 || isReservedWord(stem)) stem = 'user';
  for (;;) {
    const candidate = `${stem}${crypto.randomBytes(4).toString('hex')}`;
    if (!(await usernameProblem(candidate))) return candidate;
  }
};

export const usernameState = (user) => {
  if (!user.username_chosen_at) return 'choose';
  return user.username_changed_at ? 'locked' : 'can_change';
};

export const chooseUsername = async (user, name) => {
  const state = usernameState(user);
  const wanted = normalize(name);

  if (state === 'locked') {
    if (wanted === user.username) return user;
    throw new Forbidden(USERNAME_LOCKED, { code: 'username_locked' });
  }

  if (wanted === user.username) {
    if (state === 'can_change') return user;
    const [chosen] = await pg('users').where('id', user.id).update({ username_chosen_at: pg.fn.now() }).returning('*');
    return chosen;
  }

  const usable = await requireUsableUsername(wanted, { userId: user.id });
  const save = pg.transaction(async (trx) => {
    const changes = { username: usable };
    if (state === 'choose') {
      changes.username_chosen_at = trx.fn.now();
    } else {
      changes.username_changed_at = trx.fn.now();
      await trx('reserved_usernames')
        .insert({ name_lower: user.username.toLowerCase(), user_id: user.id })
        .onConflict('name_lower')
        .ignore();
    }
    const [updated] = await trx('users').where('id', user.id).update(changes).returning('*');
    return updated;
  });
  return save.catch((error) => {
    if (error.code === '23505') throw new Conflict(USERNAME_TAKEN, { code: 'username_taken', cause: error });
    throw error;
  });
};
