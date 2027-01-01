import pg from '../../lib/db.js';
import { logger } from '../../lib/logger.js';

export const MEASUREMENT_KINDS = ['ping', 'create', 'start', 'test'];
const MAX_VALUE_MS = 60 * 60 * 1000;

/**
 * @param {{ kind: string, type: string, region: string, country?: string | null, valueMs: number, ok?: boolean | null, steps?: Record<string, number> | null }} measurement
 */
export const recordMeasurement = async ({ kind, type, region, country = null, valueMs, ok = null, steps = null }) => {
  if (!MEASUREMENT_KINDS.includes(kind) || !type || !region) return;
  const value = Math.round(valueMs);
  if (!Number.isFinite(value) || value < 0 || value > MAX_VALUE_MS) return;
  try {
    await pg('space_measurements').insert({ kind, type, region, country, value_ms: value, ok, steps });
  } catch (err) {
    logger.error(`Failed to record a ${kind} measurement`, { err });
  }
};

export const getBootResults = (since) =>
  pg
    .from(
      pg('space_measurements')
        .whereIn('kind', ['create', 'start', 'test'])
        .where('created_at', '>', since)
        .select(
          'kind',
          'region',
          'ok',
          'created_at',
          pg.raw('row_number() over (partition by region, kind, ok order by created_at desc, id desc) as newness'),
        )
        .as('results'),
    )
    .where('newness', '<=', 2)
    .select('kind', 'region', 'ok', 'created_at');

export const getBootTimes = (type, since) =>
  pg('space_measurements')
    .whereIn('kind', ['create', 'start'])
    .where({ type, ok: true })
    .where('created_at', '>', since)
    .select('kind', 'region', 'value_ms', 'created_at');

const percentile = (fraction, name, filter = '') =>
  pg.raw(`round(percentile_cont(${fraction}) within group (order by value_ms)${filter})::int as ${name}`);

const groupKey = ({ kind, type, region }) => `${kind} ${type} ${region}`;

export const getMeasurements = async (since) => {
  const [pings, timings, steps] = await Promise.all([
    pg('space_measurements')
      .where({ kind: 'ping' })
      .where('created_at', '>', since)
      .groupBy('country', 'region')
      .select(
        'country',
        'region',
        pg.raw('count(*)::int as samples'),
        percentile(0.5, 'p50_ms'),
        percentile(0.95, 'p95_ms'),
      )
      .orderBy('samples', 'desc'),
    pg('space_measurements')
      .whereIn('kind', ['create', 'start'])
      .where('created_at', '>', since)
      .groupBy('kind', 'type', 'region')
      .select(
        'kind',
        'type',
        'region',
        pg.raw('count(*)::int as count'),
        pg.raw('(count(*) filter (where ok is false))::int as failures'),
        percentile(0.5, 'p50_ms', ' filter (where ok)'),
        percentile(0.95, 'p95_ms', ' filter (where ok)'),
      )
      .orderBy([{ column: 'kind' }, { column: 'count', order: 'desc' }]),
    pg('space_measurements')
      .joinRaw('cross join lateral jsonb_each(steps) as step(name, ms)')
      .whereIn('kind', ['create', 'start'])
      .where('created_at', '>', since)
      .where('ok', true)
      .groupBy('kind', 'type', 'region', 'step.name')
      .select(
        'kind',
        'type',
        'region',
        'step.name as step',
        pg.raw('count(*)::int as count'),
        pg.raw('round(percentile_cont(0.5) within group (order by step.ms::int))::int as p50_ms'),
      )
      .orderBy([{ column: 'p50_ms', order: 'desc' }, { column: 'step' }]),
  ]);
  const stepsOf = Map.groupBy(steps, groupKey);
  return {
    pings,
    timings: timings.map((timing) => ({
      ...timing,
      steps: (stepsOf.get(groupKey(timing)) ?? []).map(({ step, count, p50_ms }) => ({ step, count, p50_ms })),
    })),
  };
};
