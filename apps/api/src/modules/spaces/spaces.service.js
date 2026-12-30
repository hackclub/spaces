import { findSandbox } from '../../integrations/vercel-sandbox.js';
import { spaceEnterUrl } from '../../lib/space-tickets.js';
import { BadRequest, Conflict, Forbidden, NotFound } from '../../lib/errors.js';
import { spaceNameFor } from './workspace.js';
import {
  findOwnedSpace as findOwnedSpaceRow,
  findOpenableSpace,
  touchLastOpened,
  listUserSpaceRows,
} from './spaces.repo.js';
import { currentTransition } from './transitions.js';
import { logger } from '../../lib/logger.js';
import { IDLE_LIMIT_MS, MAX_RUN_MS } from '../../lib/run-limits.js';

export const lockedError = (space, action = 'used') =>
  new Forbidden(
    `This space was locked by Hack Club moderators and can't be ${action}${space.locked_reason ? `. Reason: ${space.locked_reason}` : '.'}`,
    { code: 'space_locked' },
  );

export const requireSpaceId = (spaceId) => {
  if (!spaceId) {
    throw new BadRequest('Space ID is required');
  }
};

export const findOwnedSpace = (actor, spaceId) => findOwnedSpaceRow(actor.id, spaceId);

const withoutLogin = (url) => {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    return parsed.toString();
  } catch {
    return null;
  }
};

export const spaceOpenLink = async (spaceId, user, visitor = null) => {
  const space = await findOpenableSpace(user.id, spaceId);
  if (!space) {
    throw new NotFound('Space not found');
  }
  if (space.locked_at) {
    throw lockedError(space, 'opened');
  }
  if (!space.running || !space.access_url) {
    throw new Conflict('Start this space first.');
  }

  await touchLastOpened(space.id);

  if (!space.ticket_login || !space.run_secret) {
    return { needsRestart: true };
  }
  return { url: spaceEnterUrl(space.access_url, space.run_secret, visitor) };
};

export const getSpaceStatus = async (actor, spaceId) => {
  requireSpaceId(spaceId);

  try {
    const space = await findOwnedSpace(actor, spaceId);

    if (!space) {
      throw new NotFound('Space not found or not owned by user');
    }

    const sandbox = await findSandbox(space.sandbox_name);
    if (!sandbox) {
      throw new NotFound("This space's machine could not be found");
    }

    return {
      spaceId: space.id,
      sandboxName: space.sandbox_name,
      type: space.type,
      description: space.description,
      accessUrl: space.access_url,
      status: sandbox.status,
      running: sandbox.status === 'running',
      startedAt: space.started_at,
    };
  } catch (err) {
    logger.error('Sandbox error', { err });

    if (err instanceof NotFound) {
      throw err;
    }

    throw new Error('Failed to get space status', { cause: err });
  }
};

const toTime = (value) => {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? null : time;
};

// When a running space will stop by itself: after IDLE_LIMIT_MS without
// activity (only known once the auto-stop job has read it), and at MAX_RUN_MS.
export const stopTimesFor = ({ running, started_at, last_active_at }) => {
  const started = toTime(started_at);
  if (!running || started === null) return { idle_stop_at: null, limit_stop_at: null };
  const lastActive = toTime(last_active_at);
  return {
    idle_stop_at: lastActive === null ? null : new Date(Math.max(lastActive, started) + IDLE_LIMIT_MS).toISOString(),
    limit_stop_at: new Date(started + MAX_RUN_MS).toISOString(),
  };
};

export const getUserSpaces = async (actor) => {
  try {
    const spaces = await listUserSpaceRows(actor.id);

    return spaces.map(
      ({
        workspace_dir,
        locked_at,
        locked_reason,
        ticket_login,
        started_at,
        last_active_at,
        update_ready_at,
        reserved_at,
        transition,
        ...space
      }) => {
        if (locked_at) {
          return {
            ...space,
            access_url: null,
            running: false,
            folder: space.type === 'code-server' ? spaceNameFor(workspace_dir) : null,
            needs_restart: false,
            locked: true,
            locked_reason,
            status: 'locked',
            idle_stop_at: null,
            limit_stop_at: null,
            update_ready: false,
          };
        }
        return {
          ...space,
          access_url: withoutLogin(space.access_url),
          folder: space.type === 'code-server' ? spaceNameFor(workspace_dir) : null,
          needs_restart: Boolean(space.running && !ticket_login),
          status: currentTransition({ reserved_at, transition }) ?? (space.running ? 'running' : 'stopped'),
          ...stopTimesFor({ running: space.running, started_at, last_active_at }),
          update_ready: Boolean(space.running && update_ready_at),
        };
      },
    );
  } catch (err) {
    logger.error('Database error', { err });
    throw new Error('Failed to get user spaces', { cause: err });
  }
};
