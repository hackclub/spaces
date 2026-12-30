import pg from '../../lib/db.js';
import { getUserRoles } from '../roles/permissions.service.js';
import { userEvents } from '../events/attendees.repo.js';
import { primaryMembership } from '../clubs/clubs.repo.js';

/**
 * @param {number} userId
 * @returns {Promise<{ roles: any[], membership: any, eventRows: any[] }>}
 */
export const findAccountFacts = async (userId) => {
  const { rows } = await pg.raw(
    `
    select
      (select coalesce(json_agg(role), '[]') from (?) role) as roles,
      (select row_to_json(membership) from (?) membership) as membership,
      (select coalesce(json_agg(event), '[]') from (?) event) as "eventRows"
  `,
    [
      getUserRoles(userId),
      primaryMembership(userId).select('user_club_memberships.role', 'clubs.club_name', 'clubs.display_name'),
      userEvents(userId),
    ],
  );
  return rows[0];
};
