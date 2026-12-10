import pg from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { findUserById } from '../users/users.repo.js';
import { listRunningSpacesOf } from '../spaces/spaces.repo.js';
import { adminStopSpace } from '../spaces/lifecycle.service.js';
import { spaceAccess } from '../spaces/access.service.js';

const log = logger.child({ job: 'event-access-end' });

const attendeesWithRunningSpaces = async () =>
  (
    await pg.raw(
      'select distinct a.user_id from event_attendees a join spaces s on s.user_id = a.user_id where s.running order by a.user_id',
    )
  ).rows.map((row) => row.user_id);

export const stopSpacesWithoutAccess = async (userIds) => {
  const summary = { stopped: 0, failed: 0 };
  for (const userId of userIds) {
    try {
      const user = await findUserById(userId);
      if (!user || (await spaceAccess(user)).ok) continue;
      for (const space of await listRunningSpacesOf(userId)) {
        try {
          await adminStopSpace(space.id, { reason: 'access_ended' });
          summary.stopped++;
        } catch (err) {
          summary.failed++;
          log.error('Failed to stop a space after event access ended', { spaceId: space.id, err });
        }
      }
    } catch (err) {
      summary.failed++;
      log.error('Failed to check ended event access', { userId, err });
    }
  }
  return summary;
};

export const stopEndedEventSpaces = async () => stopSpacesWithoutAccess(await attendeesWithRunningSpaces());
