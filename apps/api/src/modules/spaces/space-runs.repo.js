import pg from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { SESSION_TIMEOUT_MS } from '../../lib/run-limits.js';
import { hostnameOf } from '../../lib/validation.js';

const usageColumns = (usage) =>
  Object.fromEntries(
    Object.entries({ cpu_ms: usage?.cpuMs, sent_bytes: usage?.sentBytes, received_bytes: usage?.receivedBytes })
      .filter(([, value]) => Number.isFinite(value))
      .map(([column, value]) => [column, Math.round(value)]),
  );

/**
 * @param {number} spaceId
 * @param {string} reason
 * @param {{ timedOut?: boolean, usage?: import('../../integrations/vercel-sandbox.js').RunUsage | null }} [options]
 */
export const recordRunStop = async (spaceId, reason, { timedOut = false, usage = null } = {}) => {
  try {
    await pg('space_runs')
      .where('space_id', spaceId)
      .whereNull('stopped_at')
      .update({
        stopped_at: timedOut
          ? pg.raw("least(now(), started_at + ? * interval '1 millisecond')", [SESSION_TIMEOUT_MS])
          : new Date(),
        stop_reason: reason,
        ...usageColumns(usage),
      });
  } catch (err) {
    logger.error(`Failed to record stop of space ${spaceId}`, { err });
  }
};

/**
 * @param {number} spaceId
 * @param {import('../../integrations/vercel-sandbox.js').RunUsage | null} usage
 */
export const recordRunUsage = async (spaceId, usage) => {
  const columns = usageColumns(usage);
  if (Object.keys(columns).length === 0) return;
  try {
    await pg('space_runs')
      .where('id', pg('space_runs').max('id').where('space_id', spaceId))
      .whereNull('cpu_ms')
      .update(columns);
  } catch (err) {
    logger.error(`Failed to record the usage of space ${spaceId}`, { err });
  }
};

/**
 * @param {any} space
 * @param {{ country?: string | null, accessUrl?: string | null }} [options]
 */
export const recordRunStart = async (space, { country = null, accessUrl = null } = {}) => {
  await recordRunStop(space.id, 'restarted');
  try {
    await pg('space_runs').insert({
      space_id: space.id,
      user_id: space.user_id,
      type: space.type,
      country,
      hostname: accessUrl ? hostnameOf(accessUrl) : null,
      sandbox_name: space.sandbox_name,
      started_at: new Date(),
    });
  } catch (err) {
    logger.error(`Failed to record start of space ${space.id}`, { err });
  }
};

const MAX_RUNS_PER_ADDRESS = 50;

export const listRunsAt = (hostname) =>
  pg('space_runs')
    .join('users', 'users.id', 'space_runs.user_id')
    .leftJoin('spaces', 'spaces.id', 'space_runs.space_id')
    .leftJoin('deleted_spaces', 'deleted_spaces.space_id', 'space_runs.space_id')
    .where('space_runs.hostname', hostname)
    .orderBy('space_runs.started_at', 'desc')
    .limit(MAX_RUNS_PER_ADDRESS)
    .select(
      'space_runs.id',
      'space_runs.space_id',
      'space_runs.type',
      'space_runs.sandbox_name',
      'space_runs.started_at',
      'space_runs.stopped_at',
      'space_runs.stop_reason',
      pg.raw('coalesce(spaces.name, deleted_spaces.name) as space_name'),
      pg.raw('spaces.id is not null as space_exists'),
      'deleted_spaces.deleted_at',
      'users.id as user_id',
      'users.username',
      'users.email',
    );

const HOUR_MS = 60 * 60 * 1000;

export const UNUSUAL_RUNS = { days: 30, cpuHours: 3, sentBytes: 2 * 1024 ** 3 };

const unusualRuns = () => {
  const since = new Date(Date.now() - UNUSUAL_RUNS.days * 24 * HOUR_MS);
  return pg('space_runs')
    .where('space_runs.stopped_at', '>', since)
    .whereNotNull('space_runs.space_id')
    .where((query) =>
      query
        .where('space_runs.cpu_ms', '>=', UNUSUAL_RUNS.cpuHours * HOUR_MS)
        .orWhere('space_runs.sent_bytes', '>=', UNUSUAL_RUNS.sentBytes),
    )
    .whereNotExists(
      pg('space_runs as checked')
        .select(pg.raw('1'))
        .whereRaw('checked.space_id = space_runs.space_id')
        .where('checked.checked_at', '>', since),
    );
};

export const listUnusualSpaces = () =>
  unusualRuns()
    .join('users', 'users.id', 'space_runs.user_id')
    .leftJoin('spaces', 'spaces.id', 'space_runs.space_id')
    .leftJoin('deleted_spaces', 'deleted_spaces.space_id', 'space_runs.space_id')
    .groupBy('space_runs.space_id', 'users.id', 'spaces.id', 'deleted_spaces.space_id')
    .orderBy('last_started', 'desc')
    .select(
      'space_runs.space_id',
      pg.raw('coalesce(spaces.name, deleted_spaces.name) as space_name'),
      pg.raw('coalesce(spaces.type, deleted_spaces.type) as type'),
      pg.raw('spaces.id is not null as space_exists'),
      'users.id as user_id',
      'users.username',
      'users.email',
      pg.raw('count(*)::int as runs'),
      pg.raw('coalesce(max(space_runs.cpu_ms), 0)::float / ? as cpu_hours', [HOUR_MS]),
      pg.raw('coalesce(max(space_runs.sent_bytes), 0)::float as sent_bytes'),
      pg.raw('coalesce(max(space_runs.received_bytes), 0)::float as received_bytes'),
      pg.raw('max(space_runs.started_at) as last_started'),
    );

export const markRunsChecked = (spaceId, actorId) =>
  pg('space_runs')
    .whereIn('id', unusualRuns().where('space_runs.space_id', spaceId).select('space_runs.id'))
    .update({ checked_at: new Date(), checked_by: actorId })
    .returning(['id', 'user_id', 'type']);

export const getUsage = async (since) => {
  const end = pg.raw('coalesce(space_runs.stopped_at, now())');

  return pg('space_runs')
    .join('users', 'users.id', 'space_runs.user_id')
    .whereRaw('coalesce(space_runs.stopped_at, now()) > ?', [since])
    .groupBy('users.id')
    .select(
      'users.id',
      'users.username',
      'users.email',
      pg.raw('count(*)::int as runs'),
      pg.raw('(sum(extract(epoch from ? - greatest(space_runs.started_at, ?))) / 3600)::float as hours', [end, since]),
      pg.raw('(max(extract(epoch from ? - space_runs.started_at)) / 3600)::float as longest_hours', [end]),
      pg.raw('coalesce(sum(space_runs.cpu_ms), 0)::float / ? as cpu_hours', [HOUR_MS]),
      pg.raw('coalesce(sum(space_runs.sent_bytes), 0)::float as sent_bytes'),
      pg.raw('count(distinct date(space_runs.started_at))::int as active_days'),
      pg.raw('bool_or(space_runs.stopped_at is null) as running_now'),
      pg.raw('max(space_runs.started_at) as last_started'),
    )
    .orderBy('hours', 'desc');
};
