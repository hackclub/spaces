import pg from '../../lib/db.js';
import { deleteDesktopDrive, removeSandbox } from '../../integrations/vercel-sandbox.js';
import { CLEAN_UP_LIMIT_MS } from '../../lib/run-limits.js';
import { runWithin } from '../../lib/deadline.js';
import { RESERVATION_MS } from './transitions.js';
import { logger } from '../../lib/logger.js';

const log = logger.child({ job: 'unfinished-spaces' });

const REMOVED_AT_ONCE = 10;

/** @param {{ sandbox_name: string, drive_name: string | null }} space */
export const removeMachineAndDrive = ({ sandbox_name: name, drive_name: driveName }) =>
  runWithin(CLEAN_UP_LIMIT_MS, async () => {
    await removeSandbox(name);
    await deleteDesktopDrive(driveName);
  });

export const removeUnfinishedSpace = (spaceId) => pg('spaces').where({ id: spaceId, creating: true }).del();

export const removeUnfinishedSpaces = async () => {
  const summary = { removed: 0, failed: 0 };
  const longAgo = new Date(Date.now() - RESERVATION_MS);

  try {
    const unfinished = await pg('spaces')
      .where('creating', true)
      .where('created_at', '<', longAgo)
      .where((query) => query.whereNull('reserved_at').orWhere('reserved_at', '<', longAgo))
      .orderBy('created_at')
      .limit(REMOVED_AT_ONCE)
      .select('id', 'sandbox_name', 'drive_name');

    await Promise.all(
      unfinished.map(async (space) => {
        try {
          await removeMachineAndDrive(space);
          await removeUnfinishedSpace(space.id);
          summary.removed++;
        } catch (err) {
          summary.failed++;
          log.error('Failed to remove a space that was never finished', {
            spaceId: space.id,
            sandbox: space.sandbox_name,
            err,
          });
        }
      }),
    );
  } catch (err) {
    summary.failed++;
    log.error('Failed to look for spaces that were never finished', { err });
  }

  return summary;
};
