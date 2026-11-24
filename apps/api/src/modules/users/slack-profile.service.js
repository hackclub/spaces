import pg from '../../lib/db.js';
import { fetchSlackProfile, isSlackId, slackConfigured } from '../../integrations/slack.js';
import { logger } from '../../lib/logger.js';

const DAY = 24 * 60 * 60 * 1000;

const CLEARED = { slack_display_name: null, slack_avatar_url: null };

const saveProfile = (userId, profile) =>
  pg('users')
    .where({ id: userId })
    .update({
      ...(profile ? { slack_display_name: profile.displayName, slack_avatar_url: profile.avatarUrl } : CLEARED),
      slack_synced_at: new Date(),
    });

export const syncSlackProfile = async (userId, slackId) => {
  if (!isSlackId(slackId)) {
    await pg('users')
      .where({ id: userId })
      .update({ slack_id: null, ...CLEARED, slack_synced_at: null });
    return;
  }
  await pg('users').where({ id: userId }).update({ slack_id: slackId });
  if (!slackConfigured()) return;
  try {
    await saveProfile(userId, await fetchSlackProfile(slackId));
  } catch (err) {
    logger.error(`Failed to read the Slack profile of user ${userId}`, { err });
  }
};

export const refreshSlackProfiles = async ({ limit = 50, budgetMs = 40 * 1000 } = {}) => {
  const summary = { refreshed: 0, failed: 0, skipped: !slackConfigured() };
  if (summary.skipped) return summary;

  const started = Date.now();
  const users = await pg('users')
    .whereNotNull('slack_id')
    .where((query) => query.whereNull('slack_synced_at').orWhere('slack_synced_at', '<', new Date(Date.now() - DAY)))
    .orderBy([{ column: 'slack_synced_at', order: 'asc', nulls: 'first' }])
    .limit(limit)
    .select(['id', 'slack_id']);

  for (const user of users) {
    if (Date.now() - started > budgetMs) break;
    try {
      await saveProfile(user.id, await fetchSlackProfile(user.slack_id));
      summary.refreshed++;
    } catch (err) {
      summary.failed++;
      if (err.status === 429) break;
      logger.error(`Failed to refresh the Slack profile of user ${user.id}`, { err });
    }
  }
  return summary;
};
