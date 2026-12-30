import pg from '../../lib/db.js';

export const primaryMembership = (userId) =>
  pg('user_club_memberships')
    .join('clubs', 'user_club_memberships.club_id', 'clubs.id')
    .where('user_club_memberships.user_id', userId)
    .where('user_club_memberships.is_primary', true)
    .limit(1);

export async function getUserPrimaryMembership(userId) {
  if (!userId) {
    return null;
  }

  const membership = await primaryMembership(userId)
    .select('user_club_memberships.*', 'clubs.club_name', 'clubs.display_name', 'clubs.country', 'clubs.metadata')
    .first();

  return membership;
}

export async function getUserMemberships(userId) {
  if (!userId) {
    return [];
  }

  const memberships = await pg('user_club_memberships')
    .join('clubs', 'user_club_memberships.club_id', 'clubs.id')
    .where('user_club_memberships.user_id', userId)
    .select('user_club_memberships.*', 'clubs.club_name', 'clubs.display_name', 'clubs.country', 'clubs.metadata');

  return memberships;
}

export async function unlinkUserFromClub(userId, clubId) {
  if (!userId || !clubId) {
    throw new Error('User ID and club ID are required');
  }

  await pg('user_club_memberships').where({ user_id: userId, club_id: clubId }).delete();
}
