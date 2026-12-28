import pg from '../../lib/db.js';
import {
  findSandbox,
  listRunningSandboxes,
  readSpaceActivity,
  stopAndMeasure,
  STOP_LIMIT_MS,
} from '../../integrations/vercel-sandbox.js';
import { ACTIVITY_DEADLINE_MS, SLOW_STOP_MS, stopReasonFor, withDeadline } from './auto-stop.service.js';
import { RESERVATION_MS, claimSpace, isBusy, releaseSpace } from './transitions.js';
import { Conflict, NotFound } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { watchStep, watchSteps } from '../../lib/slow-steps.js';

const log = logger.child({ job: 'hidden-machines' });

const STAFF_OPENED = ['space.full_access', 'space.browse', 'space.read', 'space.download'];
const STAFF_CLOSED = ['space.release', 'space.stop', 'space.lock'];

const staffOpenings = async (spaceIds) => {
  const latest = await pg('admin_actions')
    .distinctOn('target_space_id')
    .whereIn('target_space_id', spaceIds)
    .whereIn('action', [...STAFF_OPENED, ...STAFF_CLOSED])
    .orderBy([{ column: 'target_space_id' }, { column: 'id', order: 'desc' }])
    .select('target_space_id', 'action', 'created_at');
  return new Map(
    latest.filter((row) => STAFF_OPENED.includes(row.action)).map((row) => [row.target_space_id, row.created_at]),
  );
};

const staffStillThere = async (sandbox, openedAt, steps) => {
  if (!openedAt) return false;
  const activity = await steps.run('read activity', () =>
    withDeadline(readSpaceActivity(sandbox), ACTIVITY_DEADLINE_MS),
  );
  return stopReasonFor({ startedAt: openedAt, sandboxRunning: true, activity }) === null;
};

const switchOff = async (space, openedAt, summary) => {
  const steps = watchSteps(log, { spaceId: space.id });
  try {
    const sandbox = await steps.run('find machine', () => findSandbox(space.sandbox_name));
    if (sandbox?.status !== 'running') return;
    if (await staffStillThere(sandbox, openedAt, steps)) {
      summary.staff++;
      return;
    }

    const current = await steps.run('claim space', () => claimSpace(space, 'stopping'));
    try {
      if (current.running) return;
      const { bytes } = await steps.run(
        'stop machine',
        () => stopAndMeasure(sandbox, current, { limitMs: STOP_LIMIT_MS }),
        { slowMs: SLOW_STOP_MS },
      );
      if (bytes !== null) {
        await steps.run('save size', () => pg('spaces').where('id', space.id).update({ stored_bytes: bytes }));
      }
    } finally {
      await steps.run('release space', () => releaseSpace(space.id));
    }

    summary.stopped++;
    log.info('Switched off a machine left running for a stopped space', {
      spaceId: space.id,
      sandbox: space.sandbox_name,
    });
  } catch (err) {
    if (err instanceof Conflict || err instanceof NotFound) return;
    summary.failed++;
    log.error('Failed to switch off a machine left running', { spaceId: space.id, step: steps.failed, err });
  }
};

export const stopHiddenMachines = async () => {
  const summary = { stopped: 0, staff: 0, unknown: 0, failed: 0 };

  try {
    const machines = await watchStep(log, 'list machines', () => listRunningSandboxes());
    const spaces = await watchStep(log, 'read spaces', () =>
      pg('spaces')
        .whereIn(
          'sandbox_name',
          machines.map(({ name }) => name),
        )
        .select('id', 'user_id', 'sandbox_name', 'running', 'reserved_at'),
    );

    const known = new Set(spaces.map((space) => space.sandbox_name));
    const unknown = machines.filter(
      ({ name, startedAt }) => !known.has(name) && Date.now() - startedAt > RESERVATION_MS,
    );
    summary.unknown = unknown.length;
    if (unknown.length > 0) {
      log.warn('Machines are running without a space', { sandboxes: unknown.map(({ name }) => name) });
    }

    const hidden = spaces.filter((space) => !space.running && !isBusy(space));
    const openings = await watchStep(log, 'read staff openings', () => staffOpenings(hidden.map((space) => space.id)));
    await Promise.all(hidden.map((space) => switchOff(space, openings.get(space.id), summary)));
  } catch (err) {
    summary.failed++;
    log.error('Failed to look for machines left running', { err });
  }

  return summary;
};
