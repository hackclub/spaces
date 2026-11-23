import pg from '../../lib/db.js';
import { fetchClubByName, checkLeaderStatus, checkMemberStatus } from '../../integrations/clubs-api.js';
import { getUserPrimaryMembership, getUserMemberships, getLeaderMemberships, unlinkUserFromClub } from './clubs.repo.js';

export { getUserPrimaryMembership, getUserMemberships, getLeaderMemberships, unlinkUserFromClub };

export {
  checkLeaderStatus,
  checkMemberStatus,
  checkClubAffiliation,
  getClubShips,
  getClubInfo,
  getClubLevel,
  getClubStatus
} from '../../integrations/clubs-api.js';

const LEADER_RECHECK_MS = 10 * 60 * 1000;

export async function getOrCreateClubByName(clubName) {
  if (!clubName) {
    return null;
  }

  let club = await pg('clubs')
    .where('club_name', clubName)
    .first();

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
        last_synced_at: new Date()
      })
      .onConflict('club_name')
      .merge(['display_name', 'country', 'metadata', 'last_synced_at'])
      .returning('*');

    return newClub;
  } catch (error) {
    console.error('Error creating club:', error);
    const [newClub] = await pg('clubs')
      .insert({
        club_name: clubName,
        last_synced_at: new Date()
      })
      .onConflict('club_name')
      .ignore()
      .returning('*');

    return newClub || await pg('clubs').where('club_name', clubName).first();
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
    const existingMembership = await trx('user_club_memberships')
      .where({ user_id: userId, club_id: clubId })
      .first();

    if (existingMembership) {
      const [updated] = await trx('user_club_memberships')
        .where({ user_id: userId, club_id: clubId })
        .update({
          role,
          source,
          last_verified_at: new Date(),
          updated_at: new Date()
        })
        .returning('*');
      return updated;
    }

    await trx('user_club_memberships')
      .where({ user_id: userId, is_primary: true })
      .update({ is_primary: false });

    const [membership] = await trx('user_club_memberships')
      .insert({
        user_id: userId,
        club_id: clubId,
        role,
        source,
        is_primary: true,
        last_verified_at: new Date()
      })
      .returning('*');

    return membership;
  });
}

const isFresh = (membership, maxAgeMs) =>
  Boolean(membership.last_verified_at) && Date.now() - new Date(membership.last_verified_at).getTime() < maxAgeMs;

async function reverifyMemberships(userId) {
  const memberships = await getUserMemberships(userId);
  if (memberships.length === 0) {
    return { failed: false };
  }

  const current = memberships.find(m => m.is_primary) || memberships[0];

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
    clubName = leader.clubName || current.club_name;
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
  if (clubName === current.club_name) {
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
  const kept = memberships.find(m => m.club_id === club.id);

  if (kept) {
    await pg('user_club_memberships')
      .where('id', kept.id)
      .update({
        role,
        source,
        is_primary: true,
        last_verified_at: new Date(),
        updated_at: new Date()
      });
  } else {
    await linkUserToClub(userId, club.id, role, source);
  }

  return { failed: false };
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

  await reverifyMemberships(userId);

  return getUserPrimaryMembership(userId);
}

export async function getVerifiedLeaderMemberships(userId) {
  const memberships = await getLeaderMemberships(userId);

  if (memberships.length === 0) {
    return { memberships: [], failed: false };
  }

  if (memberships.every(m => m.is_primary && isFresh(m, LEADER_RECHECK_MS))) {
    return { memberships, failed: false };
  }

  const { failed } = await reverifyMemberships(userId);
  if (failed) {
    return { memberships: [], failed: true };
  }

  return { memberships: await getLeaderMemberships(userId), failed: false };
}
