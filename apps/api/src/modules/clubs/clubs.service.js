import pg from '../../lib/db.js';
import { fetchClubByName, checkLeaderStatus, checkMemberStatus } from '../../integrations/clubs-api.js';
import { getUserPrimaryMembership, getUserMemberships, unlinkUserFromClub } from './clubs.repo.js';

export { getUserPrimaryMembership, getUserMemberships, unlinkUserFromClub };

export {
  checkLeaderStatus,
  checkMemberStatus,
  checkClubAffiliation,
  getClubShips,
  getClubInfo,
  getClubLevel,
  getClubStatus,
} from '../../integrations/clubs-api.js';
import { logger } from '../../lib/logger.js';

const LEADER_RECHECK_MS = 10 * 60 * 1000;
const START_RECHECK_MS = 10 * 60 * 1000;
const START_RECHECK_WAIT_MS = 3000;

export async function getOrCreateClubByName(clubName) {
  if (!clubName) {
    return null;
  }

  let club = await pg('clubs').where('club_name', clubName).first();

  if (club) {
    return club;
  }

  try {
    const clubInfo = await fetchClubByName(clubName);

    const [newClub] = await pg('clubs')
      .insert({
        club_name: clubName,
        display_name: clubInfo?.club_name || clubName,
        country: clubInfo?.venue_address_country,
        metadata: clubInfo ? JSON.stringify(clubInfo) : null,
        last_synced_at: new Date(),
      })
      .onConflict('club_name')
      .merge(['display_name', 'country', 'metadata', 'last_synced_at'])
      .returning('*');

    return newClub;
  } catch (error) {
    logger.error('Error creating club', { err: error });
    const [newClub] = await pg('clubs')
      .insert({
        club_name: clubName,
        last_synced_at: new Date(),
      })
      .onConflict('club_name')
      .ignore()
      .returning('*');

    return newClub || (await pg('clubs').where('club_name', clubName).first());
  }
}

/**
 * Links a user to a club with a specific role.
 *
 * SECURITY: This function must ONLY be called with:
 *   - userId derived from an authenticated token (via getUser())
 *   - clubId derived from a trusted database/API lookup (never from client input)
 *   - role and source verified server-side
 *
 * DO NOT expose this function directly to client-supplied parameters.
 * Misuse could allow users to assign themselves as leaders of arbitrary clubs.
 */
export async function linkUserToClub(userId, clubId, role, source) {
  if (!userId || !clubId || !role) {
    throw new Error('User ID, club ID, and role are required');
  }

  const validRoles = ['leader', 'member'];
  if (!validRoles.includes(role)) {
    throw new Error('Invalid role');
  }

  const validSources = ['leader_email', 'member_lookup'];
  if (!validSources.includes(source)) {
    throw new Error('Invalid source');
  }

  return pg.transaction(async (trx) => {
    const existingMembership = await trx('user_club_memberships').where({ user_id: userId, club_id: clubId }).first();

    await trx('user_club_memberships')
      .where({ user_id: userId, is_primary: true })
      .whereNot({ club_id: clubId })
      .update({ is_primary: false });

    if (existingMembership) {
      const [updated] = await trx('user_club_memberships')
        .where({ user_id: userId, club_id: clubId })
        .update({
          role,
          source,
          is_primary: true,
          last_verified_at: new Date(),
          updated_at: new Date(),
        })
        .returning('*');
      return updated;
    }

    const [membership] = await trx('user_club_memberships')
      .insert({
        user_id: userId,
        club_id: clubId,
        role,
        source,
        is_primary: true,
        last_verified_at: new Date(),
      })
      .returning('*');

    return membership;
  });
}

const isFresh = (membership, maxAgeMs) =>
  Boolean(membership.last_verified_at) && Date.now() - new Date(membership.last_verified_at).getTime() < maxAgeMs;

export async function syncClubMembership(userId) {
  const memberships = await getUserMemberships(userId);
  const current = memberships.find((m) => m.is_primary) || memberships[0];

  const user = await pg('users').where('id', userId).first();
  if (!user) {
    return { failed: true };
  }

  const leader = await checkLeaderStatus(user.email);
  if (leader.failed) {
    return { failed: true };
  }

  let role = null;
  let clubName = null;

  if (leader.isLeader) {
    role = 'leader';
    clubName = leader.clubName || current?.club_name;
  } else {
    const member = await checkMemberStatus(user.email);
    if (member.failed) {
      return { failed: true };
    }
    if (member.isMember && member.clubName) {
      role = 'member';
      clubName = member.clubName;
    }
  }

  let club = null;
  if (current && clubName === current.club_name) {
    club = { id: current.club_id };
  } else if (clubName) {
    club = await getOrCreateClubByName(clubName);
    if (!club) {
      return { failed: true };
    }
  }

  for (const membership of memberships) {
    if (!club || membership.club_id !== club.id) {
      await unlinkUserFromClub(userId, membership.club_id);
    }
  }

  if (!club) {
    return { failed: false };
  }

  const source = role === 'leader' ? 'leader_email' : 'member_lookup';
  const kept = memberships.find((m) => m.club_id === club.id);

  if (kept) {
    await pg('user_club_memberships').where('id', kept.id).update({
      role,
      source,
      is_primary: true,
      last_verified_at: new Date(),
      updated_at: new Date(),
    });
  } else {
    await linkUserToClub(userId, club.id, role, source);
  }

  return { failed: false };
}

export async function confirmMembership(userId, { waitMs = START_RECHECK_WAIT_MS } = {}) {
  const membership = await getUserPrimaryMembership(userId);
  if (!membership || isFresh(membership, START_RECHECK_MS)) return membership;

  const sync = syncClubMembership(userId).catch((err) => {
    logger.error(`Failed to confirm the club of user ${userId}`, { err });
    return { failed: true };
  });
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ failed: true }), waitMs);
  });
  const { failed } = await Promise.race([sync, deadline]).finally(() => clearTimeout(timer));

  return failed ? membership : getUserPrimaryMembership(userId);
}

export async function refreshMembershipIfStale(userId, maxAgeHours = 24) {
  const membership = await getUserPrimaryMembership(userId);

  if (!membership) {
    return null;
  }

  const maxAgeMs = membership.role === 'leader' ? LEADER_RECHECK_MS : maxAgeHours * 60 * 60 * 1000;

  if (isFresh(membership, maxAgeMs)) {
    return membership;
  }

  await syncClubMembership(userId);

  return getUserPrimaryMembership(userId);
}
