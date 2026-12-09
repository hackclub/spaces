import { ensureHackclubVerified, isVerifiedStatus } from '../users/users.service.js';
import { getUserPrimaryMembership } from '../clubs/clubs.service.js';
import { hasPermission } from '../roles/permissions.service.js';
import { eventAccessFor } from '../events/events.service.js';
import { Forbidden } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';

export const ACCESS_MESSAGES = {
  needs_hackclub:
    'Connect your Hack Club account and verify your identity to create and start spaces. Your spaces and files are kept.',
  needs_verification:
    'Finish verifying your identity with Hack Club to create and start spaces. Your spaces and files are kept.',
};

const eventsOf = (userId) =>
  eventAccessFor(userId).catch((err) => {
    logger.error(`Failed to check the events of user ${userId}`, { err });
    return { current: null, lastEnded: null };
  });

export const spaceAccess = async (user, { live = false } = {}) => {
  if (await hasPermission(user, 'spaces.skip_verification')) return { ok: true, via: 'perk' };
  if (await getUserPrimaryMembership(user.id)) return { ok: true, via: 'club' };

  const events = await eventsOf(user.id);
  if (events.current) return { ok: true, via: 'event', event: events.current };

  const trusted = Boolean(user.hackclub_id || user.email_verified_at);
  if (trusted) {
    const status = live ? await ensureHackclubVerified(user) : user.hackclub_verification_status;
    if (isVerifiedStatus(status)) return { ok: true, via: 'hackclub' };
  }

  return {
    ok: false,
    reason: user.hackclub_id ? 'needs_verification' : 'needs_hackclub',
    verification_status: user.hackclub_id ? (user.hackclub_verification_status ?? null) : null,
    event: events.lastEnded,
  };
};

export const requireSpaceAccess = async (user) => {
  const access = await spaceAccess(user, { live: true });
  if (access.ok) return access;
  throw new Forbidden(ACCESS_MESSAGES[access.reason], {
    code: 'access_required',
    data: { reason: access.reason, event: access.event },
  });
};
