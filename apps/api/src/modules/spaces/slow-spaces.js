import { REGION_IDS } from './regions.js';

const HOUR = 60 * 60 * 1000;
const RECENT_MS = 6 * HOUR;
const USUAL_MS = 7 * 24 * HOUR;
const MOST_RECENT = 10;
const LEAST_RECENT = 3;
const LEAST_USUAL = 10;
const SLOW_MS = 15 * 1000;

export const TIMES_KEPT_MS = RECENT_MS + USUAL_MS;

const timeOf = (row) => new Date(row.created_at).getTime();

const median = (rows) => {
  const values = rows.map(({ value_ms: ms }) => ms).sort((a, b) => a - b);
  const middle = values.length / 2;
  return Math.round((values[Math.ceil(middle) - 1] + values[Math.floor(middle)]) / 2);
};

const compare = (rows, now) => {
  const newestFirst = rows.toSorted((a, b) => timeOf(b) - timeOf(a));
  const recent = newestFirst.filter((row) => now - timeOf(row) < RECENT_MS).slice(0, MOST_RECENT);
  if (recent.length < LEAST_RECENT) return null;

  const recentSince = timeOf(recent.at(-1));
  const earlier = newestFirst.slice(recent.length).filter((row) => recentSince - timeOf(row) < USUAL_MS);
  if (earlier.length < LEAST_USUAL) return null;

  return { recent_ms: median(recent), usual_ms: median(earlier) };
};

export const slowSpaces = (rows, { now }) =>
  REGION_IDS.flatMap((region) =>
    ['create', 'start'].flatMap((kind) => {
      const times = compare(
        rows.filter((row) => row.region === region && row.kind === kind),
        now,
      );
      return times && times.recent_ms > SLOW_MS && times.recent_ms > 2 * times.usual_ms
        ? [{ kind, region, ...times }]
        : [];
    }),
  );
