import { config } from '../../lib/config.js';
import { getBootResults, getBootTimes } from './measurements.repo.js';
import { REGIONS } from './regions.js';
import { slowSpaces, TIMES_KEPT_MS } from './slow-spaces.js';
import { regionsDown, RESULTS_KEPT_MS } from './space-health.js';

export const getWarnings = async () => {
  const now = Date.now();
  const [results, times] = await Promise.all([
    getBootResults(new Date(now - RESULTS_KEPT_MS)),
    getBootTimes('code-server', new Date(now - TIMES_KEPT_MS)),
  ]);
  const down = regionsDown(results, { paused: config.spacesCreationPaused });
  const place = (region) => REGIONS[region].place;
  return {
    failing: down.map((region) => ({ region, place: place(region) })),
    slow: slowSpaces(times, { now })
      .filter(({ region }) => !down.includes(region))
      .map((row) => ({ ...row, place: place(row.region) })),
  };
};
