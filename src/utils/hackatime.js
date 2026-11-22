import pg from './db.js';
import { hackatimeMachineFor } from './sandboxes.js';
import { spaceConfigs } from '../modules/spaces/catalog.js';

const HACKATIME_URL = process.env.HACKATIME_URL || 'https://hackatime.hackclub.com';
const PAGE_SIZE = 5000;
const GAP_SECONDS = 120;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const HETZNER_IPV4 = '65.108.71.92';
const HETZNER_IPV6_PREFIX = '2a01:4f9:6b:4755:';
const HETZNER_SWITCH = new Date('2026-11-03T00:00:00Z');
const HETZNER_UNTIL = new Date('2026-11-09T00:00:00Z');
const SYNC_BUDGET_MS = 240000;
const IMPORT_BUDGET_MS = 150000;

export const hackatimeConfigured = () => Boolean(process.env.HACKATIME_ADMIN_KEY);

const adminGet = async (path, params = {}, { timeoutMs = 60000 } = {}) => {
  const url = new URL(`/api/admin/v1/${path}`, HACKATIME_URL);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, String(value));
  }
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${process.env.HACKATIME_ADMIN_KEY}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Hackatime ${path} answered ${response.status}${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return response.json();
};

const toSeconds = (time) => (time > 1e12 ? time / 1000 : time);

const FALLBACK_TYPE = 'code-server';

const fetchHeartbeats = async ({ hackatimeUserId, machine, start, end }) => {
  const heartbeats = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const data = await adminGet('user/heartbeats', {
      user_id: hackatimeUserId,
      machine,
      start_date: start ? Math.floor(start / 1000) : undefined,
      end_date: end ? Math.floor(end / 1000) : undefined,
      limit: PAGE_SIZE,
      offset
    });
    const page = data.heartbeats ?? [];
    heartbeats.push(...page.filter((heartbeat) => !heartbeat.hidden));
    if (!data.has_more || page.length === 0) break;
  }
  return heartbeats;
};

export const bucketize = (times) => {
  const sorted = times.map(toSeconds).filter(Number.isFinite).sort((a, b) => a - b);
  const buckets = new Map();

  sorted.forEach((time, index) => {
    const hour = Math.floor((time * 1000) / HOUR_MS) * HOUR_MS;
    const bucket = buckets.get(hour) ?? { seconds: 0, heartbeats: 0, first: time, last: time };
    bucket.heartbeats += 1;
    bucket.first = Math.min(bucket.first, time);
    bucket.last = Math.max(bucket.last, time);
    const previous = sorted[index - 1];
    if (previous !== undefined) {
      bucket.seconds += Math.min(time - previous, GAP_SECONDS);
    }
    buckets.set(hour, bucket);
  });

  return buckets;
};

const saveBuckets = async ({ source, machine, hackatimeUserId, spaceId = null, userId = null, spaceType = null, buckets, fromHour = 0 }) => {
  const rows = [...buckets.entries()]
    .filter(([hour]) => hour >= fromHour)
    .map(([hour, bucket]) => ({
      source,
      machine,
      hackatime_user_id: String(hackatimeUserId),
      space_id: spaceId,
      user_id: userId,
      space_type: spaceType,
      hour: new Date(hour),
      seconds: Math.round(bucket.seconds),
      heartbeats: bucket.heartbeats,
      first_at: new Date(bucket.first * 1000),
      last_at: new Date(bucket.last * 1000)
    }));

  if (rows.length === 0) return 0;

  await pg('hackatime_activity')
    .insert(rows)
    .onConflict(['machine', 'hackatime_user_id', 'hour'])
    .merge(['source', 'space_id', 'user_id', 'seconds', 'heartbeats', 'first_at', 'last_at', ...(spaceType ? ['space_type'] : [])]);

  return rows.length;
};

const sanitizeKey = (key) => (key || '').replace(/[^a-zA-Z0-9\-_]/g, '');

export const resolveHackatimeUserId = async (user) => {
  if (user.hackatime_user_id) return user.hackatime_user_id;
  const key = sanitizeKey(user.hackatime_api_key);
  if (!key) return null;

  const response = await fetch(new URL('/api/hackatime/v1/users/current', HACKATIME_URL), {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000)
  });
  if (response.status === 401 || response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error(`Hackatime users/current answered ${response.status}`);

  const id = (await response.json())?.data?.id;
  if (!id) return null;
  await pg('users').where('id', user.id).update({ hackatime_user_id: String(id) });
  return String(id);
};

const syncSpace = async (space, fromHour) => {
  const hackatimeUserId = await resolveHackatimeUserId({ id: space.user_id, hackatime_api_key: space.hackatime_api_key, hackatime_user_id: space.hackatime_user_id });
  if (!hackatimeUserId) return null;
  const machine = hackatimeMachineFor(space.id);
  const heartbeats = await fetchHeartbeats({ hackatimeUserId, machine, start: fromHour - GAP_SECONDS * 1000, end: Date.now() });
  return saveBuckets({
    source: 'spaces',
    machine,
    hackatimeUserId,
    spaceId: space.id,
    userId: space.user_id,
    spaceType: space.type ?? null,
    buckets: bucketize(heartbeats.map((heartbeat) => heartbeat.time)),
    fromHour
  });
};

export const recalculateSpacesActivity = async ({ afterId = 0, budgetMs = SYNC_BUDGET_MS } = {}) => {
  const deadline = Date.now() + budgetMs;
  const spaces = await pg('hackatime_activity as a')
    .join('spaces as s', 's.id', 'a.space_id')
    .join('users as u', 'u.id', 's.user_id')
    .where('a.source', 'spaces')
    .where('a.space_id', '>', afterId)
    .groupBy('s.id', 's.user_id', 's.type', 'u.hackatime_api_key', 'u.hackatime_user_id')
    .orderBy('s.id')
    .select('s.id', 's.user_id', 's.type', 'u.hackatime_api_key', 'u.hackatime_user_id')
    .min('a.hour as first_hour');

  let lastId = afterId;
  let failed = 0;
  for (const space of spaces) {
    if (Date.now() > deadline) break;
    try {
      await syncSpace(space, new Date(space.first_hour).getTime());
    } catch (err) {
      failed += 1;
      console.error(`Failed to recalculate Hackatime time for space ${space.id}:`, err.message);
    }
    lastId = space.id;
  }

  return { afterId: lastId, remaining: spaces.filter((space) => space.id > lastId).length, failed };
};

const TYPE_SIGNS = [
  ['love2d', /cupid|hackclub-spaces/i],
  ['godot', /godot/i],
  ['blender', /blender/i],
  ['renpy', /vscodium|renpy/i],
  ['code-server', /vs ?code|code-server|vscode/i]
];

export const typeFromHeartbeats = (heartbeats) => {
  const counts = new Map();
  for (const heartbeat of heartbeats) {
    const text = `${heartbeat.editor ?? ''} ${heartbeat.user_agent ?? ''}`;
    const match = TYPE_SIGNS.find(([, pattern]) => pattern.test(text));
    if (match) counts.set(match[0], (counts.get(match[0]) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? FALLBACK_TYPE;
};

export const typeDeletedSpacesActivity = async ({ budgetMs = SYNC_BUDGET_MS, limit = 50 } = {}) => {
  if (!hackatimeConfigured()) return { skipped: 'HACKATIME_ADMIN_KEY is not set' };
  const deadline = Date.now() + budgetMs;
  const machines = await pg('hackatime_activity')
    .whereNull('space_type')
    .groupBy('machine', 'hackatime_user_id')
    .select('machine', 'hackatime_user_id')
    .min('hour as first_hour')
    .limit(limit);

  const summary = { machines: machines.length, typed: 0, failed: 0 };
  for (const row of machines) {
    if (Date.now() > deadline) break;
    try {
      const start = new Date(row.first_hour).getTime();
      const data = await adminGet('user/heartbeats', {
        user_id: row.hackatime_user_id,
        machine: row.machine,
        start_date: Math.floor(start / 1000),
        limit: 100
      });
      const spaceType = typeFromHeartbeats(data.heartbeats ?? []);
      await pg('hackatime_activity')
        .where({ machine: row.machine, hackatime_user_id: row.hackatime_user_id })
        .whereNull('space_type')
        .update({ space_type: spaceType });
      summary.typed += 1;
    } catch (err) {
      summary.failed += 1;
      console.error(`Failed to work out the space type of ${row.machine}:`, err.message);
    }
  }
  return summary;
};

export const syncSpacesActivity = async ({ lookbackMs = 3 * HOUR_MS, budgetMs = SYNC_BUDGET_MS } = {}) => {
  if (!hackatimeConfigured()) return { skipped: 'HACKATIME_ADMIN_KEY is not set' };

  const deadline = Date.now() + budgetMs;
  const fromHour = Math.floor((Date.now() - lookbackMs) / HOUR_MS) * HOUR_MS;
  const recentIds = await pg('space_runs')
    .whereNotNull('space_id')
    .where((query) => query.whereNull('stopped_at').orWhere('stopped_at', '>=', new Date(fromHour)))
    .distinct('space_id')
    .pluck('space_id');
  const spaces = recentIds.length
    ? await pg('spaces')
      .join('users', 'users.id', 'spaces.user_id')
      .whereIn('spaces.id', recentIds)
      .select('spaces.id', 'spaces.user_id', 'spaces.type', 'users.hackatime_api_key', 'users.hackatime_user_id')
    : [];

  const summary = { spaces: spaces.length, hours: 0, failed: 0, noKey: 0, unfinished: 0 };
  for (const space of spaces) {
    if (Date.now() > deadline) {
      summary.unfinished += 1;
      continue;
    }
    try {
      const hours = await syncSpace(space, fromHour);
      if (hours === null) summary.noKey += 1;
      else summary.hours += hours;
    } catch (err) {
      summary.failed += 1;
      console.error(`Failed to sync Hackatime time for space ${space.id}:`, err.message);
    }
  }
  return summary;
};

const isHetznerIp = (ip) => {
  const value = String(ip ?? '').toLowerCase();
  return value === HETZNER_IPV4 || value.startsWith(HETZNER_IPV6_PREFIX);
};

export const hetznerImportProgress = async () => {
  const rows = await pg('hackatime_imports').select('status').count('* as n').groupBy('status');
  const counts = Object.fromEntries(rows.map((row) => [row.status, Number(row.n)]));
  const lastError = await pg('hackatime_imports').where('status', 'failed').orderBy('updated_at', 'desc').first('error');
  return {
    pending: counts.pending ?? 0,
    done: counts.done ?? 0,
    failed: counts.failed ?? 0,
    noKey: counts.no_key ?? 0,
    lastError: lastError?.error ?? null,
    started: rows.length > 0
  };
};

export const startHetznerImport = async () => {
  const userIds = await pg('spaces').where('created_at', '<', HETZNER_SWITCH).distinct('user_id').pluck('user_id');
  if (userIds.length) {
    await pg('hackatime_imports').insert(userIds.map((userId) => ({ user_id: userId }))).onConflict('user_id').ignore();
  }
  return userIds.length;
};

export const continueHetznerImport = async ({ budgetMs = IMPORT_BUDGET_MS } = {}) => {
  const deadline = Date.now() + budgetMs;

  while (Date.now() < deadline) {
    const job = await pg('hackatime_imports').where('status', 'pending').orderBy('updated_at').first();
    if (!job) break;

    const finish = (status, error = null) => pg('hackatime_imports')
      .where('user_id', job.user_id)
      .update({ status, error: error ? error.slice(0, 500) : null, updated_at: pg.fn.now() });

    try {
      const user = await pg('users').where('id', job.user_id).first('id', 'hackatime_api_key', 'hackatime_user_id');
      const hackatimeUserId = user ? await resolveHackatimeUserId(user) : null;
      if (!hackatimeUserId) {
        await finish('no_key');
        continue;
      }

      const { first } = await pg('spaces').where('user_id', job.user_id).min('created_at as first').first();
      const start = first ? new Date(first).getTime() - DAY_MS : undefined;
      const heartbeats = (await fetchHeartbeats({ hackatimeUserId, start, end: HETZNER_UNTIL.getTime() }))
        .filter((heartbeat) => isHetznerIp(heartbeat.ip_address));

      const byMachine = new Map();
      for (const heartbeat of heartbeats) {
        const machine = heartbeat.machine ?? '';
        if (!byMachine.has(machine)) byMachine.set(machine, []);
        byMachine.get(machine).push(heartbeat.time);
      }
      for (const [machine, times] of byMachine) {
        await saveBuckets({ source: 'hetzner', machine, hackatimeUserId, userId: job.user_id, spaceType: FALLBACK_TYPE, buckets: bucketize(times) });
      }

      await finish('done');
    } catch (err) {
      console.error(`Failed to import old server Hackatime time for user ${job.user_id}:`, err.message);
      await finish('failed', err.message);
    }
  }

  return hetznerImportProgress();
};

export const restartHetznerImport = () => pg('hackatime_imports')
  .whereIn('status', ['done', 'failed'])
  .update({ status: 'pending', error: null, updated_at: pg.fn.now() });

export const retryFailedHetznerImports = () => pg('hackatime_imports')
  .where('status', 'failed')
  .update({ status: 'pending', error: null, updated_at: pg.fn.now() });


const ACTIVITY_SQL = `
  with activity as (
    select a.id, a.source, a.machine, a.hackatime_user_id, a.space_id, a.user_id, a.hour, a.seconds, a.heartbeats, a.first_at, a.last_at,
      coalesce(a.space_id, m.space_id) as effective_space_id,
      coalesce(a.user_id, m.user_id, s.user_id) as effective_user_id,
      coalesce(a.space_type, s.type, '${FALLBACK_TYPE}') as space_type
    from hackatime_activity a
    left join hackatime_legacy_machines m on m.machine = a.machine
    left join spaces s on s.id = coalesce(a.space_id, m.space_id)
    where a.hour >= ? and (?::text is null or coalesce(a.space_type, s.type, '${FALLBACK_TYPE}') = ?) and not coalesce(s.hackatime_excluded, false)
  )
`;

const typeLabel = (type) => spaceConfigs[type]?.title ?? type;

const tracksHackatime = (config) => config.kind === 'editor' || Boolean(config.hackatime);

export const hackatimeReportTypes = () => Object.keys(spaceConfigs);

const summarizeTypes = async (since) => {
  const [activity, combined, spaceCounts] = await Promise.all([
    pg.raw(`${ACTIVITY_SQL}
      select space_type, source, sum(seconds)::bigint as seconds, min(first_at) as first_at, max(last_at) as last_at
      from activity group by 1, 2`, [since, null, null]),
    pg.raw(`${ACTIVITY_SQL}
      select space_type,
        count(distinct coalesce(effective_user_id::text, 'h' || hackatime_user_id::text)) as people,
        count(distinct coalesce(effective_space_id::text, machine)) as spaces,
        count(distinct date_trunc('day', hour)) as active_days
      from activity group by 1`, [since, null, null]),
    pg('spaces').where({ creating: false, hackatime_excluded: false }).select('type').count('* as count').groupBy('type')
  ]);

  const byType = new Map();
  const entry = (type) => {
    if (!byType.has(type)) {
      const config = spaceConfigs[type];
      byType.set(type, {
        type,
        label: typeLabel(type),
        tracksHackatime: config ? tracksHackatime(config) : null,
        seconds: 0,
        bySource: {},
        people: 0,
        spaces: 0,
        activeDays: 0,
        totalSpaces: 0,
        firstAt: null,
        lastAt: null
      });
    }
    return byType.get(type);
  };

  for (const type of Object.keys(spaceConfigs)) entry(type);
  for (const row of activity.rows) {
    const item = entry(row.space_type);
    const seconds = Number(row.seconds);
    item.seconds += seconds;
    item.bySource[row.source] = (item.bySource[row.source] ?? 0) + seconds;
    if (!item.firstAt || row.first_at < item.firstAt) item.firstAt = row.first_at;
    if (!item.lastAt || row.last_at > item.lastAt) item.lastAt = row.last_at;
  }
  for (const row of combined.rows) {
    const item = entry(row.space_type);
    item.people = Number(row.people);
    item.spaces = Number(row.spaces);
    item.activeDays = Number(row.active_days);
  }
  for (const row of spaceCounts) {
    if (byType.has(row.type)) byType.get(row.type).totalSpaces = Number(row.count);
  }

  const total = [...byType.values()].reduce((sum, item) => sum + item.seconds, 0);
  return [...byType.values()]
    .map((item) => ({ ...item, share: total ? item.seconds / total : 0 }))
    .sort((a, b) => b.seconds - a.seconds || a.label.localeCompare(b.label));
};

export const getHackatimeReport = async ({ days = 30, type = null } = {}) => {
  const since = days ? new Date(Math.floor((Date.now() - days * DAY_MS) / DAY_MS) * DAY_MS) : new Date(0);
  const params = [since, type, type];

  const [totals, daily, users, spaces, tracked, progress, byType, excluded] = await Promise.all([
    pg.raw(`${ACTIVITY_SQL}
      select source, sum(seconds)::bigint as seconds, min(first_at) as first_at, max(last_at) as last_at
      from activity group by source`, params),
    pg.raw(`${ACTIVITY_SQL}
      select to_char(date_trunc('day', hour), 'YYYY-MM-DD') as day, sum(seconds)::bigint as seconds
      from activity group by 1 order by 1`, params),
    pg.raw(`${ACTIVITY_SQL}
      select activity.effective_user_id as user_id, activity.hackatime_user_id, u.username, u.email,
        sum(seconds)::bigint as seconds, min(first_at) as first_at, max(last_at) as last_at
      from activity left join users u on u.id = activity.effective_user_id
      group by 1, 2, 3, 4 order by seconds desc`, params),
    pg.raw(`${ACTIVITY_SQL}
      select activity.effective_space_id as space_id, activity.effective_user_id as user_id, activity.hackatime_user_id,
        activity.machine, activity.source, s.name, activity.space_type as type,
        sum(seconds)::bigint as seconds, min(first_at) as first_at, max(last_at) as last_at
      from activity left join spaces s on s.id = activity.effective_space_id
      group by 1, 2, 3, 4, 5, 6, 7 order by seconds desc`, params),
    pg('hackatime_activity').where('source', 'spaces').min('hour as since').first(),
    hetznerImportProgress(),
    summarizeTypes(since),
    pg('spaces').where('hackatime_excluded', true).count('* as count').first()
  ]);

  const dailyByDay = new Map(daily.rows.map((row) => [row.day, Number(row.seconds)]));
  const firstDay = daily.rows[0]?.day;
  const start = days ? since : (firstDay ? new Date(`${firstDay}T00:00:00Z`) : new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS));
  const series = [];
  for (let day = start.getTime(); day <= Date.now(); day += DAY_MS) {
    const key = new Date(day).toISOString().slice(0, 10);
    series.push({ day: key, hours: Math.round(((dailyByDay.get(key) ?? 0) / 3600) * 10) / 10 });
  }

  const spacesByUser = new Map();
  for (const row of spaces.rows) {
    const key = `${row.user_id ?? ''}|${row.hackatime_user_id}`;
    if (!spacesByUser.has(key)) spacesByUser.set(key, []);
    spacesByUser.get(key).push({
      spaceId: row.space_id,
      name: row.name,
      type: row.type,
      typeLabel: typeLabel(row.type),
      machine: row.machine,
      source: row.source,
      seconds: Number(row.seconds),
      firstAt: row.first_at,
      lastAt: row.last_at
    });
  }

  const bySource = Object.fromEntries(totals.rows.map((row) => [row.source, Number(row.seconds)]));

  return {
    configured: hackatimeConfigured(),
    days,
    type,
    typeLabel: type ? typeLabel(type) : null,
    byType,
    since,
    trackingSince: tracked?.since ?? null,
    totalSeconds: Object.values(bySource).reduce((sum, seconds) => sum + seconds, 0),
    bySource,
    firstAt: totals.rows.reduce((first, row) => (!first || row.first_at < first ? row.first_at : first), null),
    lastAt: totals.rows.reduce((last, row) => (!last || row.last_at > last ? row.last_at : last), null),
    daily: series,
    users: users.rows.map((row) => ({
      userId: row.user_id,
      username: row.username,
      email: row.email,
      hackatimeUserId: row.hackatime_user_id,
      seconds: Number(row.seconds),
      firstAt: row.first_at,
      lastAt: row.last_at,
      spaces: spacesByUser.get(`${row.user_id ?? ''}|${row.hackatime_user_id}`) ?? []
    })),
    hetznerImport: progress,
    excludedSpaces: Number(excluded?.count ?? 0)
  };
};
