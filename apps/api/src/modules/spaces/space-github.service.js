import { findSandbox, signInGithub, signOutGithub } from '../../integrations/vercel-sandbox.js';
import { currentGithubLogin, githubStatus, GITHUB_SPACE_MARGIN_MS } from '../oauth/github.service.js';
import { findUserById } from '../users/users.repo.js';
import { configFor, githubTarget } from './catalog.js';
import {
  setSpaceGithubExpiry,
  listSignedInSpaces,
  listResignableSpaces,
  listUsersWithExpiringGithub,
} from './spaces.repo.js';
import { logger } from '../../lib/logger.js';

const targetFor = (space) => githubTarget(configFor(space.type));

export const signSpaceIn = async (sandbox, space, github) => {
  const target = targetFor(space);
  if (!target || !github) return false;
  if (!(await signInGithub(sandbox, github, target))) return false;
  await setSpaceGithubExpiry(space.id, github.expiresAt);
  return true;
};

export const signSpaceOut = async (sandbox, space) => {
  const target = targetFor(space);
  if (!target) return true;
  if (!(await signOutGithub(sandbox, target))) return false;
  await setSpaceGithubExpiry(space.id, null);
  return true;
};

const forEachRunning = async (spaces, task) => {
  const summary = { done: 0, skipped: 0, failed: 0 };
  for (const space of spaces) {
    try {
      const sandbox = await findSandbox(space.sandbox_name);
      if (sandbox?.status !== 'running') {
        summary.skipped++;
      } else if (await task(sandbox, space)) {
        summary.done++;
      } else {
        summary.failed++;
      }
    } catch (err) {
      summary.failed++;
      logger.error(`Failed to update the GitHub sign-in of space ${space.id}`, { err });
    }
  }
  return summary;
};

export const resignRunningSpaces = async (userId, github) =>
  forEachRunning(
    (await listResignableSpaces(userId)).filter((space) => new Date(space.github_token_expires_at) < github.expiresAt),
    (sandbox, space) => signSpaceIn(sandbox, space, github),
  );

export const signOutRunningSpaces = async (userId) => forEachRunning(await listSignedInSpaces(userId), signSpaceOut);

export const githubLoginFor = async (user, options) => {
  const github = await currentGithubLogin(user, options);
  if (github?.refreshed) {
    await resignRunningSpaces(user.id, github);
  }
  return github;
};

export const syncSpaceGithub = async (sandbox, space, user) => {
  if (!targetFor(space)) return;
  const github = space.github_sign_in
    ? await githubLoginFor(user, { minValidityMs: GITHUB_SPACE_MARGIN_MS, checkAccount: true })
    : null;
  if (!(await signSpaceIn(sandbox, space, github))) {
    await signSpaceOut(sandbox, space);
  }
};

export const refreshSpacesGithub = async ({ withinMs = GITHUB_SPACE_MARGIN_MS } = {}) => {
  const summary = { users: 0, signedIn: 0, signedOut: 0, skipped: 0, failed: 0 };
  const userIds = await listUsersWithExpiringGithub(new Date(Date.now() + withinMs));

  for (const userId of userIds) {
    summary.users++;
    try {
      const user = await findUserById(userId);
      const github = user ? await currentGithubLogin(user, { minValidityMs: withinMs }) : null;
      let result;
      if (github) {
        result = await resignRunningSpaces(userId, github);
        summary.signedIn += result.done;
      } else if (githubStatus(await findUserById(userId)) !== 'connected') {
        result = await signOutRunningSpaces(userId);
        summary.signedOut += result.done;
      } else {
        summary.failed++;
        continue;
      }
      summary.skipped += result.skipped;
      summary.failed += result.failed;
    } catch (err) {
      summary.failed++;
      logger.error(`Failed to refresh GitHub in the spaces of user ${userId}`, { err });
    }
  }

  return summary;
};
