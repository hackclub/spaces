import pg from "../../lib/db.js";
import { findSandbox } from "../../integrations/vercel-sandbox.js";
import { recordRunStop } from "./space-runs.repo.js";
import { claimSpace, releaseSpace } from "./transitions.js";
import { Conflict } from "../../lib/errors.js";
import { logger } from '../../lib/logger.js';

const log = logger.child({ job: 'auto-stop' });

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

export const stopExpiredSpaces = async () => {
  const summary = { stopped: 0, reconciled: 0, busy: 0, failed: 0 };

  try {
    const threeHoursAgo = new Date(Date.now() - THREE_HOURS_MS);

    const runningSpaces = await pg('spaces')
      .where('running', true)
      .select(['id', 'sandbox_name', 'user_id', 'type', 'started_at']);

    for (const space of runningSpaces) {
      try {
        const sandbox = await findSandbox(space.sandbox_name);
        const expired = space.started_at && new Date(space.started_at) < threeHoursAgo;

        if (sandbox && sandbox.status === "running" && !expired) {
          continue;
        }

        const wasRunning = sandbox && sandbox.status === "running";

        const current = await claimSpace(space, 'stopping');
        if (!current.running) {
          await releaseSpace(space.id);
          continue;
        }

        try {
          if (wasRunning) {
            await sandbox.stop();
          }
          await pg('spaces')
            .where('id', space.id)
            .update({ running: false, reserved_at: null, transition: null });
        } catch (err) {
          await releaseSpace(space.id).catch(() => {});
          throw err;
        }

        if (wasRunning) {
          summary.stopped++;
          log.info('Stopped space after 3 hours', { spaceId: space.id, sandbox: space.sandbox_name });
        } else {
          summary.reconciled++;
          log.info('Space was already stopped, marked it stopped', { spaceId: space.id });
        }

        await recordRunStop(space.id, wasRunning ? 'auto-stop' : 'timed-out', { timedOut: !wasRunning });
      } catch (err) {
        if (err instanceof Conflict) {
          summary.busy++;
          continue;
        }
        summary.failed++;
        log.error('Failed to stop space', { spaceId: space.id, err });
      }
    }
  } catch (err) {
    log.error('Failed to stop expired spaces', { err });
  }

  return summary;
};

export const startAutoStopJob = () => {
  const INTERVAL_MS = 5 * 60 * 1000;

  log.info('Checking every 5 minutes for spaces running over 3 hours');

  stopExpiredSpaces();

  setInterval(() => {
    stopExpiredSpaces();
  }, INTERVAL_MS);
};
