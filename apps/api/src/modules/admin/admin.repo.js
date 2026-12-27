import pg from '../../lib/db.js';
import { likePattern } from '../../lib/validation.js';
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

export const listUsersWithActivity = (staffPermissionKeys, { before = null, limit, search = null, filters = {} }) =>
  pg('users')
    .leftJoin('spaces', 'spaces.user_id', 'users.id')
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
    .modify((query) => {
      if (before) query.where('users.id', '<', before);
      if (search) {
        query.where((match) =>
          match
            .whereRaw('lower(users.email) like ?', [likePattern(search)])
            .orWhereRaw('lower(users.username) like ?', [likePattern(search)])
            .orWhereRaw('users.id::text = ?', [search]),
        );
      }
      filterUsers(query, filters);
    })
    .groupBy('users.id')
    .orderBy('users.id', 'desc')
    .limit(limit);

export const listSpacesWithOwners = ({ before = null, limit, search = null, searchEmails = false }) =>
  pg('spaces')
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
    .join('users', 'spaces.user_id', 'users.id')
    .where('spaces.creating', false)
    .modify((query) => {
      if (before) query.where('spaces.id', '<', before);
      if (search) {
        query.where((match) => {
          match
            .whereRaw('lower(spaces.name) like ?', [likePattern(search)])
            .orWhereRaw('lower(spaces.type) like ?', [likePattern(search)])
            .orWhereRaw('lower(users.username) like ?', [likePattern(search)])
            .orWhereRaw('lower(spaces.sandbox_name) like ?', [likePattern(search)])
            .orWhereRaw('spaces.id::text = ?', [search]);
          if (searchEmails) match.orWhereRaw('lower(users.email) like ?', [likePattern(search)]);
        });
      }
    })
    .orderBy('spaces.id', 'desc')
    .limit(limit);

export const updateUserReturning = async (userId, updates, fields) => {
  const [updated] = await pg('users').where('id', userId).update(updates).returning(fields);
  return updated;
};

export const findUserByEmailIgnoringCase = (email) => pg('users').whereRaw('lower(email) = ?', [email]).first();

export const listRunningSpaceIds = (userId) => pg('spaces').where({ user_id: userId, running: true }).select('id');

export const listUserSpaceSummaries = (userId) => pg('spaces').where('user_id', userId).select('id', 'name', 'type');

export const deleteUser = (userId) => pg('users').where('id', userId).delete();
