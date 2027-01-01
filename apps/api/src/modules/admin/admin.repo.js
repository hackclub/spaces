import pg from '../../lib/db.js';
import { likePattern } from '../../lib/validation.js';
import { sortAndSkip } from './list-sorting.js';
import { filterUsers } from './user-filters.js';

export const countSpacesOverview = async (inactiveSince) => {
  const [userCount] = await pg('users').count('id as count');
  const [spaceCount] = await pg('spaces').count('id as count');
  const [activeSpaces] = await pg('spaces').where('running', true).count('id as count');
  const [inactiveSpaces] = await pg('spaces')
    .where('running', false)
    .whereRaw('COALESCE(last_opened_at, started_at, created_at) < ?', [inactiveSince])
    .count('id as count');

  return { userCount, spaceCount, activeSpaces, inactiveSpaces };
};

/** @returns {[string, string[]]} */
const matchId = (column, search, partial) =>
  partial ? [`${column}::text like ?`, [likePattern(search)]] : [`${column}::text = ?`, [search]];

/** @param {{ search?: string | null, partialIds?: boolean, ids?: number[], filters?: Record<string, any> }} wanted */
const matchingUsers = ({ search = null, partialIds = false, ids, filters = {} }) =>
  pg('users')
    .leftJoin('spaces', 'spaces.user_id', 'users.id')
    .modify((query) => {
      if (ids) query.whereIn('users.id', ids);
      if (search) {
        query.where((match) =>
          match
            .whereRaw('lower(users.email) like ?', [likePattern(search)])
            .orWhereRaw('lower(users.username) like ?', [likePattern(search)])
            .orWhereRaw(...matchId('users.id', search, partialIds)),
        );
      }
      filterUsers(query, filters);
    })
    .groupBy('users.id');

export const listUsersWithActivity = (staffPermissionKeys, { sort, cursor = null, limit, ...wanted }) =>
  matchingUsers(wanted)
    .select(
      'users.id',
      'users.email',
      'users.username',
      'users.max_spaces',
      'users.max_running',
      'users.max_storage_gb',
      'users.beta_access',
      'users.is_superadmin',
      'users.suspended_at',
      'users.suspended_reason',
      pg.raw(
        `coalesce((select json_agg(json_build_object('id', r.id, 'name', r.name, 'staff', (r.permissions && ?::text[]) or cardinality(r.grants) > 0) order by r.name) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = users.id), '[]'::json) as roles`,
        [staffPermissionKeys],
      ),
      'users.hackclub_verification_status',
      pg.raw('users.hackclub_id is not null as hackclub_linked'),
      pg.raw(
        "exists (select 1 from user_club_memberships m where m.user_id = users.id and m.role = 'leader') as club_leader",
      ),
      pg.raw('exists (select 1 from user_club_memberships m where m.user_id = users.id) as in_club'),
      pg.raw('count(spaces.id)::int as "spaceCount"'),
      pg.raw('(count(spaces.id) filter (where spaces.running))::int as "runningCount"'),
      pg.raw('coalesce(sum(spaces.stored_bytes), 0)::float8 as "storageBytes"'),
      pg.raw('max(coalesce(spaces.last_opened_at, spaces.started_at)) as last_active'),
    )
    .modify(sortAndSkip, sort, { table: 'users', cursor, grouped: true })
    .limit(limit);

const countRows = async (query) => {
  const { rows } = await pg.raw('select count(*)::int as count from (?) as found', [query]);
  return rows[0].count;
};

export const summarizeUsers = async (wanted) => {
  const [matching, total, roles] = await Promise.all([
    countRows(matchingUsers(wanted).select('users.id')),
    countRows(pg('users').select('id')),
    pg('roles').whereIn('id', pg('user_roles').select('role_id')).select('id', 'name').orderBy('name'),
  ]);
  return { matching, total, roles };
};

const MASKED_EMAIL = String.raw`regexp_replace(users.email, '^(.).*(@[^@]*)$', '\1***\2')`;

const LAST_OPENED = 'coalesce(spaces.last_opened_at, spaces.started_at)';

/** @type {Record<string, (inactiveSince?: Date) => [string, Date[]?]>} */
const SPACE_STATUSES = {
  running: () => ['spaces.running is true'],
  stopped: () => ['spaces.running is not true'],
  locked: () => ['spaces.locked_at is not null'],
  favorite: () => ['spaces.is_favorite is true'],
  inactive: (inactiveSince) => [
    `spaces.running is not true and coalesce(${LAST_OPENED}, spaces.created_at) < ?`,
    [inactiveSince],
  ],
  never: () => [`${LAST_OPENED} is null`],
};

export const SPACE_STATUS_KEYS = Object.keys(SPACE_STATUSES);

/**
 * @param {{
 *   search?: string | null,
 *   partialIds?: boolean,
 *   emails?: 'whole' | 'masked' | null,
 *   type?: string,
 *   status?: string,
 *   ids?: number[],
 *   inactiveSince?: Date,
 * }} wanted
 */
const matchingSpaces = ({ search = null, partialIds = false, emails = null, type, status, ids, inactiveSince }) =>
  pg('spaces')
    .join('users', 'spaces.user_id', 'users.id')
    .where('spaces.creating', false)
    .modify((query) => {
      if (type) query.where('spaces.type', type);
      if (status) query.whereRaw(...SPACE_STATUSES[status](inactiveSince));
      if (ids) query.whereIn('spaces.id', ids);
      if (search) {
        query.where((match) => {
          match
            .whereRaw('lower(spaces.name) like ?', [likePattern(search)])
            .orWhereRaw('lower(spaces.type) like ?', [likePattern(search)])
            .orWhereRaw('lower(users.username) like ?', [likePattern(search)])
            .orWhereRaw('lower(spaces.sandbox_name) like ?', [likePattern(search)])
            .orWhereRaw(...matchId('spaces.id', search, partialIds));
          if (emails) {
            match.orWhereRaw(`lower(${emails === 'whole' ? 'users.email' : MASKED_EMAIL}) like ?`, [
              likePattern(search),
            ]);
          }
        });
      }
    });

export const listSpacesWithOwners = ({ sort, cursor = null, limit, ...wanted }) =>
  matchingSpaces(wanted)
    .select(
      'spaces.id',
      'spaces.type',
      'spaces.sandbox_name',
      'spaces.running',
      'spaces.started_at',
      'spaces.last_opened_at',
      'spaces.created_at',
      'spaces.name',
      'spaces.is_favorite',
      'spaces.locked_at',
      'spaces.locked_reason',
      'spaces.hackatime_excluded',
      'spaces.user_id',
      'users.username',
      'users.email',
    )
    .modify(sortAndSkip, sort, { table: 'spaces', cursor })
    .limit(limit);

export const summarizeSpaces = async (wanted) => {
  const [matching, total, types] = await Promise.all([
    countRows(matchingSpaces(wanted).select('spaces.id')),
    countRows(matchingSpaces({}).select('spaces.id')),
    matchingSpaces({}).whereNotNull('spaces.type').distinct('spaces.type').orderBy('spaces.type').pluck('spaces.type'),
  ]);
  return { matching, total, types };
};

export const updateUserReturning = async (userId, updates, fields) => {
  const [updated] = await pg('users').where('id', userId).update(updates).returning(fields);
  return updated;
};

export const findUserByEmailIgnoringCase = (email) => pg('users').whereRaw('lower(email) = ?', [email]).first();

export const listRunningSpaceIds = (userId) => pg('spaces').where({ user_id: userId, running: true }).select('id');

export const listUserSpaceSummaries = (userId) => pg('spaces').where('user_id', userId).select('id', 'name', 'type');

export const deleteUser = (userId) => pg('users').where('id', userId).delete();
