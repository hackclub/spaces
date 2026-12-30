import { ensureHackclubVerified, isVerifiedStatus } from '../users/users.service.js';
import { confirmMembership, getUserPrimaryMembership } from '../clubs/clubs.service.js';
import { hasPermission } from '../roles/permissions.service.js';
import { eventAccessFor } from '../events/events.service.js';
import { requireNotSuspended } from '../suspensions/suspensions.service.js';
import { Forbidden } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';

export const ACCESS_MESSAGES = {
  needs_hackclub:
    'Connect your HCA account and verify your identity to create and start spaces. Your spaces and files are kept.',
  needs_verification:
    'Finish verifying your identity with HCA to create and start spaces. Your spaces and files are kept.',
};

const eventsOf = (userId, eventRows) =>
  eventAccessFor(userId, { eventRows }).catch((err) => {
    logger.error(`Failed to check the events of user ${userId}`, { err });
    return { current: null, lastEnded: null };
  });

const membershipOf = (userId, { confirmClub, facts }) => {
  if (confirmClub) return confirmMembership(userId);
  return facts ? facts.membership : getUserPrimaryMembership(userId);
};

/**
 * @param {any} user
 * @param {{ live?: boolean, confirmClub?: boolean, facts?: { roles: any[], membership: any, eventRows: any[] } | null }} [options]
 */
export const spaceAccess = async (user, { live = false, confirmClub = false, facts = null } = {}) => {
  if (await hasPermission(user, 'spaces.skip_verification', facts?.roles)) return { ok: true, via: 'perk' };
  if (await membershipOf(user.id, { confirmClub, facts })) return { ok: true, via: 'club' };

  const events = await eventsOf(user.id, facts?.eventRows);
  if (events.current) return { ok: true, via: 'event', event: events.current };

  const status = live ? await ensureHackclubVerified(user) : user.hackclub_verification_status;
  if (isVerifiedStatus(status)) return { ok: true, via: 'hackclub' };

  return {
    ok: false,
    reason: user.hackclub_id ? 'needs_verification' : 'needs_hackclub',
    verification_status: user.hackclub_id ? (user.hackclub_verification_status ?? null) : null,
    event: events.lastEnded,
  };
};

export const requireSpaceAccess = async (user, { confirmClub = true } = {}) => {
  await requireNotSuspended(user.id);
  const access = await spaceAccess(user, { live: true, confirmClub });
  if (access.ok) return access;
  throw new Forbidden(ACCESS_MESSAGES[access.reason], {
    code: 'access_required',
    data: { reason: access.reason, event: access.event },
  });
};
