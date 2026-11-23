import pg from "../../lib/db.js";
import { findSandbox } from "../../integrations/vercel-sandbox.js";
import { recordRunStop } from "./space-runs.repo.js";
import { claimSpace, releaseSpace } from "./transitions.js";
import { Conflict } from "../../lib/errors.js";

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

export const stopExpiredSpaces = async () => {
  const summary = { stopped: 0, reconciled: 0, busy: 0, failed: 0 };

  try {
    const threeHoursAgo = new Date(Date.now() - THREE_HOURS_MS);

    const runningSpaces = await pg('spaces')
      .where('running', true)
      .select(['id', 'container_id', 'user_id', 'type', 'started_at']);

    for (const space of runningSpaces) {
      try {
        const sandbox = await findSandbox(space.container_id);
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
          console.log(`[Auto-stop] Stopped space ${space.id} (sandbox ${space.container_id}) - runtime exceeded 3 hours`);
        } else {
          summary.reconciled++;
          console.log(`[Auto-stop] Space ${space.id} was already stopped, updated database status`);
        }

        await recordRunStop(space.id, wasRunning ? 'auto-stop' : 'timed-out', { timedOut: !wasRunning });
      } catch (err) {
        if (err instanceof Conflict) {
          summary.busy++;
          continue;
        }
        summary.failed++;
        console.error(`[Auto-stop] Failed to stop space ${space.id}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[Auto-stop] Error in stopExpiredSpaces:', err);
  }

  return summary;
};

export const startAutoStopJob = () => {
  const INTERVAL_MS = 5 * 60 * 1000;

  console.log('[Auto-stop] Starting auto-stop job - checking every 5 minutes for spaces running > 3 hours');

  stopExpiredSpaces();

  setInterval(() => {
    stopExpiredSpaces();
  }, INTERVAL_MS);
};
