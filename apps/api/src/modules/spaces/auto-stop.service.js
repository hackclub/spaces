import pg from '../../lib/db.js';
import {
  findSandbox,
  readSpaceActivity,
  stopAndMeasure,
  STOP_LIMIT_MS,
  usageOf,
} from '../../integrations/vercel-sandbox.js';
import { IDLE_LIMIT_MS, MAX_RUN_MS, NO_REPORT_LIMIT_MS } from '../../lib/run-limits.js';
import { recordRunStop } from './space-runs.repo.js';
import { recordMeasurement } from './measurements.repo.js';
import { claimSpace, releaseSpace } from './transitions.js';
import { storedBytesUpdate } from './storage.service.js';
import { Conflict } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { watchStep, watchSteps } from '../../lib/slow-steps.js';

const log = logger.child({ job: 'auto-stop' });

const SPACES_AT_ONCE = 5;

const startTime = (startedAt) => {
  const started = startedAt ? new Date(startedAt).getTime() : null;
  return started === null || Number.isNaN(started) ? null : started;
};

// When the space was last used: its last input or heavy work, but never
// earlier than this run's start (the activity file may be from an older run).
export const lastActiveAt = ({ startedAt, activity }) => {
  const started = startTime(startedAt);
  if (started === null || !activity) return null;
  return Math.max(started, activity.lastInput, activity.lastBusy);
};

/**
 * @param {{ startedAt: any, sandboxRunning: boolean, activity: any, lastReportedAt?: any, now?: number }} space
 */
export const stopReasonFor = ({ startedAt, sandboxRunning, activity, lastReportedAt = null, now = Date.now() }) => {
  if (!sandboxRunning) return 'timed-out';
  const started = startTime(startedAt);
  if (started === null) return null;
  if (now - started >= MAX_RUN_MS) return 'time-limit';
  const lastActive = lastActiveAt({ startedAt, activity });
  if (lastActive === null) {
    const lastKnown = Math.max(started, startTime(lastReportedAt) ?? 0);
    return now - lastKnown >= NO_REPORT_LIMIT_MS ? 'no-report' : null;
  }
  return now - lastActive >= IDLE_LIMIT_MS ? 'idle' : null;
};

const LOG_MESSAGES = {
  idle: 'Stopped idle space',
  'no-report': 'Stopped a space that no longer reports its activity',
  'time-limit': 'Stopped space at the time limit',
  suspended: 'Stopped a space of a suspended account',
  'timed-out': 'Space was already stopped, marked it stopped',
};

const SUMMARY_KEYS = {
  idle: 'idle',
  'no-report': 'noReport',
  'time-limit': 'stopped',
  suspended: 'suspended',
  'timed-out': 'reconciled',
};

export const ACTIVITY_DEADLINE_MS = 20 * 1000;
export const SLOW_STOP_MS = 30 * 1000;

export const withDeadline = (promise, ms) => {
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([promise.catch(() => null), deadline]).finally(() => clearTimeout(timer));
};

const checkSpace = async (space, summary) => {
  const steps = watchSteps(log, { spaceId: space.id });
  try {
    const sandbox = await steps.run('find machine', () => findSandbox(space.sandbox_name));
    const sandboxRunning = Boolean(sandbox) && sandbox.status === 'running';
    const activity = sandboxRunning
      ? await steps.run('read activity', () => withDeadline(readSpaceActivity(sandbox), ACTIVITY_DEADLINE_MS))
      : null;
    const reason =
      sandboxRunning && space.owner_suspended
        ? 'suspended'
        : stopReasonFor({
            startedAt: space.started_at,
            sandboxRunning,
            activity,
            lastReportedAt: space.last_active_at,
          });
    if (!reason) {
      if (activity?.ping) {
        await steps.run('save ping', () =>
          recordMeasurement({
            kind: 'ping',
            type: space.type,
            region: space.region,
            country: space.country,
            valueMs: activity.ping.ms,
          }),
        );
      }
      if (activity?.updateReady) {
        await steps.run('save update state', () =>
          pg('spaces')
            .where({ id: space.id, running: true })
            .whereNull('update_ready_at')
            .update({ update_ready_at: new Date() }),
        );
      }
      const lastActive = lastActiveAt({ startedAt: space.started_at, activity });
      if (lastActive !== null) {
        await steps.run('save last activity', () =>
          pg('spaces')
            .where({ id: space.id, running: true })
            .update({ last_active_at: new Date(lastActive) }),
        );
      }
      return;
    }

    const current = await steps.run('claim space', () => claimSpace(space, 'stopping'));
    if (!current.running) {
      await steps.run('release space', () => releaseSpace(space.id));
      return;
    }

    let usage;
    try {
      const measured = sandboxRunning
        ? await steps.run('stop machine', () => stopAndMeasure(sandbox, space, { limitMs: STOP_LIMIT_MS }), {
            slowMs: SLOW_STOP_MS,
          })
        : { bytes: null, usage: usageOf(sandbox) };
      usage = measured.usage;
      await steps.run('save space', () =>
        pg('spaces')
          .where('id', space.id)
          .update({ running: false, reserved_at: null, transition: null, ...storedBytesUpdate(measured.bytes) }),
      );
    } catch (err) {
      await steps.run('release space', () => releaseSpace(space.id)).catch(() => {});
      throw err;
    }

    summary[SUMMARY_KEYS[reason]]++;
    log.info(LOG_MESSAGES[reason], { spaceId: space.id, sandbox: space.sandbox_name });
    await steps.run('record run', () => recordRunStop(space.id, reason, { timedOut: reason === 'timed-out', usage }));
  } catch (err) {
    if (err instanceof Conflict) {
      summary.busy++;
      return;
    }
    summary.failed++;
    log.error('Failed to stop space', { spaceId: space.id, step: steps.failed, err });
  }
};

export const stopExpiredSpaces = async () => {
  const summary = { stopped: 0, idle: 0, noReport: 0, suspended: 0, reconciled: 0, busy: 0, failed: 0 };

  try {
    const runningSpaces = await watchStep(log, 'list running spaces', () =>
      pg('spaces')
        .where('running', true)
        .select([
          'id',
          'sandbox_name',
          'drive_name',
          'user_id',
          'type',
          'region',
          'started_at',
          'last_active_at',
          pg('users')
            .select(pg.raw('suspended_at is not null'))
            .whereRaw('users.id = spaces.user_id')
            .as('owner_suspended'),
          pg('space_runs')
            .select('country')
            .whereRaw('space_runs.space_id = spaces.id')
            .whereNull('stopped_at')
            .orderBy('started_at', 'desc')
            .limit(1)
            .as('country'),
        ]),
    );

    const waiting = runningSpaces.values();
    const worker = async () => {
      for (const space of waiting) await checkSpace(space, summary);
    };
    await Promise.all(Array.from({ length: SPACES_AT_ONCE }, worker));
  } catch (err) {
    log.error('Failed to stop expired spaces', { err });
  }

  return summary;
};

export const startAutoStopJob = () => {
  const INTERVAL_MS = 5 * 60 * 1000;

  log.info('Checking every 5 minutes for idle spaces and spaces past the time limit');

  stopExpiredSpaces();

  setInterval(() => {
    stopExpiredSpaces();
  }, INTERVAL_MS);
};
