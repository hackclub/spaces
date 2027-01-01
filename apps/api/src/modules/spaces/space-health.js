import { OFFERED_REGION_IDS, REGION_IDS } from './regions.js';

const HOUR = 60 * 60 * 1000;

export const RESULTS_KEPT_MS = 24 * HOUR;
const FAILURES_WINDOW_MS = 6 * HOUR;
const QUIET_MS = HOUR;
const SILENCE_MS = 2 * HOUR;

const timeOf = (result) => (result ? new Date(result.created_at).getTime() : 0);

const historyOf = (results, region) => {
  const newestFirst = results.filter((result) => result.region === region).sort((a, b) => timeOf(b) - timeOf(a));
  const ofKind = (wanted) => newestFirst.filter(({ kind }) => kind === wanted);
  return { tests: ofKind('test'), creates: ofKind('create'), starts: ofKind('start') };
};

const lastTwoFailed = ([latest, previous]) => Boolean(latest && previous && !latest.ok && !previous.ok);

const needsTest = ({ tests: [lastTest], creates, starts }, now) => {
  if (lastTest && !lastTest.ok) return true;
  return [creates, starts].some(
    (tries) =>
      lastTwoFailed(tries) && now - timeOf(tries[1]) < FAILURES_WINDOW_MS && timeOf(lastTest) < timeOf(tries[0]),
  );
};

const silentFor = (results, ms, now) =>
  !results.some((result) => (result.kind === 'test' || result.ok) && now - timeOf(result) < ms);

export const regionsToTest = (results, { now, paused }) => {
  if (paused) return [];
  const failing = REGION_IDS.filter((region) => needsTest(historyOf(results, region), now));
  if (failing.length > 0 || !silentFor(results, QUIET_MS, now)) return failing;

  const testedAt = (region) => timeOf(historyOf(results, region).tests[0]);
  return [OFFERED_REGION_IDS.reduce((next, region) => (testedAt(region) < testedAt(next) ? region : next))];
};

export const regionsDown = (results, { paused }) =>
  paused ? [] : REGION_IDS.filter((region) => lastTwoFailed(historyOf(results, region).tests));

export const spacesHealth = (results, { now, paused }) => {
  const regions = regionsDown(results, { paused });
  return { up: paused || (regions.length === 0 && !silentFor(results, SILENCE_MS, now)), regions };
};
