import {
  clearHackatimeKey,
  findSandbox,
  hackatimeMachineFor,
  writeHackatimeConfig,
} from '../../integrations/vercel-sandbox.js';
import { configFor } from './catalog.js';
import { listRunningSpacesOf } from './spaces.repo.js';
import { logger } from '../../lib/logger.js';

export const removeSpaceHackatimeKey = (sandbox, space) =>
  clearHackatimeKey(sandbox, { desktop: configFor(space.type)?.kind === 'gui' });

export const removeHackatimeKeyFromRunningSpaces = async (userId) => {
  const spaces = await listRunningSpacesOf(userId);
  await Promise.all(
    spaces.map(async (space) => {
      try {
        const sandbox = await findSandbox(space.sandbox_name);
        if (sandbox?.status === 'running') await removeSpaceHackatimeKey(sandbox, space);
      } catch (err) {
        logger.error(`Failed to remove the Hackatime key from space ${space.id}`, { err });
      }
    }),
  );
};

const hasOldHackatimeKey = (user, space) =>
  Boolean(
    !user.hackatime_api_key &&
    user.hackatime_unlinked_at &&
    space.started_at &&
    new Date(space.started_at) < new Date(user.hackatime_unlinked_at),
  );

export const setUpSpaceHackatime = async (sandbox, user, space) => {
  const config = configFor(space.type);
  if (hasOldHackatimeKey(user, space)) await removeSpaceHackatimeKey(sandbox, space);
  if (config?.hackatime) {
    await writeHackatimeConfig(sandbox, user.hackatime_api_key, hackatimeMachineFor(space.id), {
      inHome: config.kind !== 'gui',
    });
  }
};
