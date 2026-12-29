import { z, id } from '../../lib/schemas.js';

const GB = 1024 ** 3;
const DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_LIMITS = { max_spaces: 10, max_running: 1, max_storage_gb: 30 };

const LAST_ACTIVE = 'max(coalesce(spaces.last_opened_at, spaces.started_at))';
const ROLES = 'select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = users.id';
const CLUBS = 'select 1 from user_club_memberships m where m.user_id = users.id';

const NUMBERS = {
  max_spaces: { about: 'their limit on how many spaces they can have', sql: 'users.max_spaces' },
  max_running: { about: 'their limit on spaces running at once', sql: 'users.max_running' },
  max_storage_gb: { about: 'their storage limit in GB', sql: 'users.max_storage_gb' },
  spaces: { about: 'how many spaces they have now', sql: 'count(spaces.id)', total: true },
  storage_gb: {
    about: 'how many GB their spaces use now',
    sql: `coalesce(sum(spaces.stored_bytes), 0) / ${GB}.0`,
    total: true,
  },
};

const FLAGS = {
  custom_limits: {
    about: 'whether any of their three limits differs from the default',
    sql: Object.entries(DEFAULT_LIMITS)
      .map(([limit, value]) => `users.${limit} <> ${value}`)
      .join(' or '),
  },
  running: { about: 'whether a space of theirs is running now', sql: 'bool_or(spaces.running)', total: true },
  suspended: { about: 'whether they are suspended', sql: 'users.suspended_at is not null' },
  beta_access: { about: 'whether they have beta access', sql: 'users.beta_access' },
  superadmin: { about: 'whether they are a superadmin', sql: 'users.is_superadmin' },
  has_role: { about: 'whether they have any role', sql: `exists (${ROLES})` },
  superadmin_or_role: {
    about: 'whether they are a superadmin or have any role',
    sql: `users.is_superadmin or exists (${ROLES})`,
  },
  beta_tester: {
    about: 'whether they can use beta space types, which superadmins always can',
    sql: 'users.beta_access or users.is_superadmin',
  },
  verified: {
    about: 'whether Hack Club has verified them, whatever their age',
    sql: "users.hackclub_verification_status in ('verified', 'verified_eligible', 'verified_but_over_18')",
  },
  in_club: { about: 'whether they are in a club', sql: `exists (${CLUBS})` },
  club_leader: { about: 'whether they lead a club', sql: `exists (${CLUBS} and m.role = 'leader')` },
  hackclub_linked: { about: 'whether Hack Club Auth is linked', sql: 'users.hackclub_id is not null' },
};

const WORDS = {
  role: { about: 'the name of a role they have', sql: `exists (${ROLES} and lower(r.name) = lower(?))` },
  verification: {
    about: 'their Hack Club verification status, such as verified_eligible, verified, pending or needs_submission',
    sql: 'users.hackclub_verification_status = ?',
  },
};

const IDS = {
  role_id: { about: 'the ID of a role they have', sql: `exists (${ROLES} and r.id = ?)` },
};

const DAYS = {
  active_within_days: { about: 'they used a space in the last this many days', sql: `${LAST_ACTIVE} >= ?` },
  inactive_for_days: {
    about: 'they have used a space before, but not in the last this many days',
    sql: `${LAST_ACTIVE} < ?`,
  },
};

const FILTERS = [
  ...Object.entries(NUMBERS).flatMap(([name, { about, sql, total }]) => [
    { name: `${name}_from`, kind: 'number', about: `At least this: ${about}`, sql: `${sql} >= ?`, total },
    { name: `${name}_to`, kind: 'number', about: `At most this: ${about}`, sql: `${sql} <= ?`, total },
  ]),
  ...Object.entries(FLAGS).map(([name, { about, sql, total }]) => ({
    name,
    kind: 'flag',
    about: `Filter by ${about}`,
    sql: `((${sql}) is true) = ?`,
    total,
  })),
  ...Object.entries(WORDS).map(([name, { about, sql }]) => ({
    name,
    kind: 'word',
    about: `Filter by ${about}`,
    sql,
    total: false,
  })),
  ...Object.entries(IDS).map(([name, { about, sql }]) => ({
    name,
    kind: 'id',
    about: `Filter by ${about}`,
    sql,
    total: false,
  })),
  ...Object.entries(DAYS).map(([name, { about, sql }]) => ({
    name,
    kind: 'days',
    about: `Only people where ${about}`,
    sql,
    total: true,
  })),
];

const fieldsOf = (kinds) =>
  Object.fromEntries(FILTERS.map(({ name, kind, about }) => [name, kinds[kind](name).optional().describe(about)]));

export const userFilterInput = fieldsOf({
  number: () => z.number().min(0),
  days: () => z.number().int().min(1).max(3650),
  flag: () => z.boolean(),
  word: () => z.string().trim().min(1).max(100),
  id: () => z.number().int().positive(),
});

export const onOff = (name) =>
  z
    .union([z.boolean(), z.enum(['true', 'false'])], `${name} must be true or false`)
    .transform((value) => String(value) === 'true');

export const userFilterQuery = fieldsOf({
  number: (name) => z.coerce.number(`${name} must be a number`).min(0, `${name} can't be below 0`),
  days: (name) => {
    const message = `${name} must be a whole number from 1 to 3650`;
    return z.coerce.number(message).int(message).min(1, message).max(3650, message);
  },
  flag: onOff,
  id: (name) => id(`${name} must be an ID`),
  word: (name) => z.string(`${name} must be text`).trim().min(1, `${name} is empty`).max(100, `${name} is too long`),
});

export const filterUsers = (query, filters) => {
  for (const { name, kind, sql, total } of FILTERS) {
    const given = filters[name];
    if (given === undefined) continue;
    const value = kind === 'days' ? new Date(Date.now() - given * DAY) : given;
    if (total) query.havingRaw(sql, [value]);
    else query.whereRaw(sql, [value]);
  }
};
