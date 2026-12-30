import pg from '../../lib/db.js';
import { Conflict, NotFound } from '../../lib/errors.js';

export const SPACE_LIMIT_LOCK = 7301;

export const RESERVATION_MS = 15 * 60 * 1000;

const BUSY_MESSAGES = {
  creating: 'This space is still being created.',
  starting: 'This space is already starting. Give it a moment.',
  stopping: 'This space is stopping. Give it a moment.',
  deleting: 'This space is being deleted.',
};

export const lockUserSpaces = (trx, userId) =>
  trx.raw('select pg_advisory_xact_lock(?, ?)', [SPACE_LIMIT_LOCK, userId]);

export const isBusy = (space) =>
  Boolean(space.reserved_at) && new Date(space.reserved_at) > new Date(Date.now() - RESERVATION_MS);

export const currentTransition = (space) => (isBusy(space) ? (space.transition ?? 'starting') : null);

export const busyError = (space) =>
  new Conflict(BUSY_MESSAGES[space.creating ? 'creating' : space.transition] ?? BUSY_MESSAGES.starting, {
    code: 'space_busy',
  });

export const claimSpace = (space, transition) =>
  pg.transaction(async (trx) => {
    await lockUserSpaces(trx, space.user_id);

    const current = await trx('spaces').where('id', space.id).first();
    if (!current) {
      throw new NotFound('Space not found');
    }
    if (isBusy(current)) {
      throw busyError(current);
    }

    await trx('spaces').where('id', space.id).update({ reserved_at: new Date(), transition });
    return current;
  });

export const releaseSpace = (spaceId) =>
  pg('spaces').where('id', spaceId).update({ reserved_at: null, transition: null });
