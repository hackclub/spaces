import pg from '../../lib/db.js';
import { logger } from '../../lib/logger.js';

export const MEASUREMENT_KINDS = ['ping', 'create', 'start'];
const MAX_VALUE_MS = 60 * 60 * 1000;

export const recordMeasurement = async ({ kind, type, region, country = null, valueMs, ok = null }) => {
  if (!MEASUREMENT_KINDS.includes(kind) || !type || !region) return;
  const value = Math.round(valueMs);
  if (!Number.isFinite(value) || value < 0 || value > MAX_VALUE_MS) return;
  try {
    await pg('space_measurements').insert({ kind, type, region, country, value_ms: value, ok });
  } catch (err) {
    logger.error(`Failed to record a ${kind} measurement`, { err });
  }
};

const percentile = (fraction, name, filter = '') =>
  pg.raw(`round(percentile_cont(${fraction}) within group (order by value_ms)${filter})::int as ${name}`);

export const getMeasurements = async (since) => {
  const [pings, timings] = await Promise.all([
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
  ]);
  return { pings, timings };
};
