import pg from '../../lib/db.js';
import { fetchSlackProfile, findSlackProfileByEmail, isSlackId, slackConfigured } from '../../integrations/slack.js';
import { logger } from '../../lib/logger.js';

const DAY = 24 * 60 * 60 * 1000;
const LOOKUP_RETRY_MS = 7 * DAY;
const STOP_CODES = new Set(['missing_scope', 'invalid_auth', 'not_authed', 'token_revoked', 'account_inactive']);

const profileFields = (profile) => ({
  slack_display_name: profile?.displayName ?? null,
  slack_avatar_url: profile?.avatarUrl ?? null,
  slack_synced_at: new Date(),
});

const updateUser = (userId, fields) => pg('users').where({ id: userId }).update(fields);

export const syncSlackProfile = async (userId, slackId) => {
  if (!isSlackId(slackId)) return;
  await updateUser(userId, { slack_id: slackId });
  if (!slackConfigured()) return;
  try {
    await updateUser(userId, profileFields(await fetchSlackProfile(slackId)));
  } catch (err) {
    logger.error(`Failed to read the Slack profile of user ${userId}`, { err });
  }
};

const usersToLookUp = (limit) =>
  pg('users')
    .whereNull('slack_id')
    .whereNotNull('email')
    .where((query) =>
      query.whereNull('slack_lookup_at').orWhere('slack_lookup_at', '<', new Date(Date.now() - LOOKUP_RETRY_MS)),
    )
    .orderBy([{ column: 'slack_lookup_at', order: 'asc', nulls: 'first' }, 'id'])
    .limit(limit)
    .select(['id', 'email']);

const usersToRefresh = (limit) =>
  pg('users')
    .whereNotNull('slack_id')
    .where((query) => query.whereNull('slack_synced_at').orWhere('slack_synced_at', '<', new Date(Date.now() - DAY)))
    .orderBy([{ column: 'slack_synced_at', order: 'asc', nulls: 'first' }, 'id'])
    .limit(limit)
    .select(['id', 'slack_id']);

const runBatch = async (users, task, deadline, label) => {
  const summary = { done: 0, failed: 0, stopped: null };
  for (const user of users) {
    if (Date.now() > deadline) {
      summary.stopped = 'out_of_time';
      break;
    }
    try {
      await task(user);
      summary.done++;
    } catch (err) {
      summary.failed++;
      if (err.status === 429 || STOP_CODES.has(err.code)) {
        summary.stopped = err.code || 'rate_limited';
        logger.error(`Stopped ${label} for this run`, { err });
        break;
      }
      logger.error(`Failed ${label} for user ${user.id}`, { err });
    }
  }
  return summary;
};

const lookUp = async (user) => {
  const profile = await findSlackProfileByEmail(user.email);
  const lookedUp = { slack_lookup_at: new Date() };
  const claimed = profile
    ? await pg('users')
        .where({ id: user.id })
        .whereNull('slack_id')
        .update({ ...lookedUp, slack_id: profile.id, ...profileFields(profile) })
    : 0;
  if (!claimed) await updateUser(user.id, lookedUp);
};

const refresh = async (user) => updateUser(user.id, profileFields(await fetchSlackProfile(user.slack_id)));

export const syncSlackProfiles = async ({ lookups = 40, refreshes = 40, budgetMs = 45 * 1000 } = {}) => {
  if (!slackConfigured()) return { skipped: true };
  const deadline = Date.now() + budgetMs;
  const lookedUp = await runBatch(await usersToLookUp(lookups), lookUp, deadline, 'the Slack lookup by email');
  const refreshed = await runBatch(await usersToRefresh(refreshes), refresh, deadline, 'the Slack profile refresh');
  return { skipped: false, lookedUp, refreshed };
};
