import { findSandbox, signInGithub, signOutGithub } from '../../integrations/vercel-sandbox.js';
import { currentGithubLogin } from '../oauth/github.service.js';
import { configFor, githubTarget } from './catalog.js';
import { listRunningSpacesOf } from './spaces.repo.js';
import { logger } from '../../lib/logger.js';

const targetFor = (space) => githubTarget(configFor(space.type));

const signSpaceIn = async (sandbox, space, github) => {
  const target = targetFor(space);
  if (!target || !github) return false;
  return signInGithub(sandbox, github, target);
};

export const signSpaceOut = async (sandbox, space) => {
  const target = targetFor(space);
  if (!target) return true;
  return signOutGithub(sandbox, target);
};

export const signOutRunningSpaces = async (userId) => {
  const summary = { done: 0, skipped: 0, failed: 0 };
  const spaces = (await listRunningSpacesOf(userId)).filter(targetFor);
  for (const space of spaces) {
    try {
      const sandbox = await findSandbox(space.sandbox_name);
      if (sandbox?.status !== 'running') {
        summary.skipped++;
      } else if (await signSpaceOut(sandbox, space)) {
        summary.done++;
      } else {
        summary.failed++;
      }
    } catch (err) {
      summary.failed++;
      logger.error(`Failed to sign space ${space.id} out of GitHub`, { err });
    }
  }
  return summary;
};

export const syncSpaceGithub = async (sandbox, space, user) => {
  if (!targetFor(space)) return;
  const github = space.github_sign_in ? await currentGithubLogin(user, { checkAccount: true }) : null;
  if (!(await signSpaceIn(sandbox, space, github))) {
    await signSpaceOut(sandbox, space);
  }
};
