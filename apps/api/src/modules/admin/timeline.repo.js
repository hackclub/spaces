import pg from '../../lib/db.js';
import { z } from '../../lib/schemas.js';
import { BadRequest } from '../../lib/errors.js';

const UNKNOWN_TIME_ZONE = '22023';

const KINDS = ['account', 'sign_in', 'space_created', 'run', 'action', 'space_deleted', 'hackatime'];

const THEIR_SPACES = `
  select id from spaces where user_id = :userId
  union
  select space_id from deleted_spaces where user_id = :userId
`;

const SOURCES = {
  account: `
    select created_at as at, id, null::int as space_id, null::jsonb as extra
    from users where id = :userId
  `,
  sign_in: `
    select created_at as at, id, null::int as space_id, jsonb_build_object('method', method) as extra
    from logins where user_id = :userId
  `,
  space_created: `
    select created_at as at, id, id as space_id, null::jsonb as extra
    from spaces where user_id = :userId
    union all
    select created_at, space_id, space_id, null::jsonb
    from deleted_spaces where user_id = :userId and created_at is not null
  `,
  run: `
    select started_at as at, id, space_id,
      jsonb_build_object('type', type, 'stopped_at', stopped_at, 'stop_reason', stop_reason) as extra
    from space_runs where user_id = :userId
  `,
  action: `
    select action.created_at as at, action.id, action.target_space_id as space_id,
      jsonb_build_object(
        'type', action.target_space_type,
        'name', action.target_space_name,
        'action', action.action,
        'actor', coalesce(actor.username, action.actor_email),
        'details', action.details,
        'reason', action.reason
      ) as extra
    from admin_actions action
    left join users actor on actor.id = action.actor_id
    where action.target_user_id = :userId or action.target_space_id = any(array(${THEIR_SPACES}))
  `,
  space_deleted: `
    select deleted_at as at, space_id as id, space_id, null::jsonb as extra
    from deleted_spaces where user_id = :userId
  `,
  hackatime: `
    select ((day + interval '1 day') at time zone :timeZone) - interval '1 microsecond' as at,
      to_char(day, 'YYYYMMDD')::int as id, null::int as space_id,
      jsonb_build_object('day', to_char(day, 'YYYY-MM-DD'), 'seconds', seconds) as extra
    from (
      select date_trunc('day', activity.hour at time zone :timeZone) as day, sum(activity.seconds) as seconds
      from hackatime_activity activity
      left join hackatime_legacy_machines machine on machine.machine = activity.machine
      left join spaces on spaces.id = coalesce(activity.space_id, machine.space_id)
      where activity.id = any(array(
          select id from hackatime_activity where user_id = :userId
          union
          select id from hackatime_activity
          where user_id is null and space_id in (select id from spaces where user_id = :userId)
          union
          select id from hackatime_activity
          where user_id is null and machine in (
            select machine from hackatime_legacy_machines
            where user_id = :userId or space_id in (select id from spaces where user_id = :userId)
          )
        ))
        and coalesce(activity.user_id, machine.user_id, spaces.user_id) = :userId
        and not coalesce(spaces.hackatime_excluded, false)
      group by 1
      having sum(activity.seconds) > 0
    ) days
  `,
};

const AFTER = `(timestamptz 'epoch' + :at * interval '1 microsecond')`;

const pastCursor = (rank, cursor) => {
  if (!cursor) return 'true';
  if (rank === cursor.rank) return `(at, id) < (${AFTER}, :id)`;
  return `at ${rank < cursor.rank ? '<=' : '<'} ${AFTER}`;
};

const timelineQuery = (kinds, cursor) => `
  with page as (
    select * from (${kinds
      .map((kind) => {
        const rank = KINDS.indexOf(kind);
        return `(
          select at, ${rank} as rank, id, space_id, extra from (${SOURCES[kind]}) ${kind}
          where ${pastCursor(rank, cursor)}
          order by at desc, id desc limit :size
        )`;
      })
      .join(' union all ')}) entries
    order by at desc, rank desc, id desc limit :size
  )
  select page.*, (extract(epoch from page.at) * 1000000)::bigint as position,
    spaces.id is not null as space_exists,
    coalesce(spaces.name, deleted_spaces.name) as space_name,
    coalesce(spaces.type, deleted_spaces.type) as space_type
  from page
  left join spaces on spaces.id = page.space_id
  left join deleted_spaces on deleted_spaces.space_id = page.space_id
  order by page.at desc, page.rank desc, page.id desc
`;

const cursorParts = z.tuple([
  z.string().regex(/^\d{1,17}$/),
  z
    .number()
    .int()
    .min(0)
    .max(KINDS.length - 1),
  z.number().int().positive().max(2147483647),
]);

export const readTimelineCursor = (given) => {
  if (!given) return null;
  try {
    const [at, rank, id] = cursorParts.parse(JSON.parse(Buffer.from(given, 'base64url').toString()));
    return { at, rank, id };
  } catch {
    throw new BadRequest("That page isn't part of this timeline");
  }
};

const cursorAt = ({ position, rank, id }) =>
  Buffer.from(JSON.stringify([String(position), rank, id])).toString('base64url');

const describeRow = ({ at, rank, id, space_id: spaceId, extra, ...row }) => {
  const kind = KINDS[rank];
  const { type = null, name = null, ...rest } = extra ?? {};
  if (rest.stopped_at) rest.stopped_at = new Date(rest.stopped_at);
  return {
    key: `${kind}-${id}`,
    kind,
    at,
    ...rest,
    ...(spaceId
      ? {
          space: {
            id: spaceId,
            name: row.space_name ?? name,
            type: row.space_type ?? type,
            exists: row.space_exists,
          },
        }
      : {}),
  };
};

/**
 * @param {number} userId
 * @param {{
 *   kinds: string[],
 *   cursor?: { at: string, rank: number, id: number } | null,
 *   limit: number,
 *   timeZone: string,
 * }} options
 */
export const getTimeline = async (userId, { kinds, cursor = null, limit, timeZone }) => {
  const ask = (zone) => pg.raw(timelineQuery(kinds, cursor), { ...cursor, userId, timeZone: zone, size: limit + 1 });
  const { rows } = await ask(timeZone).catch((err) => {
    if (err.code !== UNKNOWN_TIME_ZONE) throw err;
    return ask('UTC');
  });
  const shown = rows.slice(0, limit);
  return {
    entries: shown.map(describeRow),
    nextCursor: rows.length > limit ? cursorAt(shown[shown.length - 1]) : null,
  };
};
