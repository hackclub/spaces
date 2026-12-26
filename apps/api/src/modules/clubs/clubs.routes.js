import express from 'express';
import {
  getUserPrimaryMembership,
  refreshMembershipIfStale,
  syncClubMembership,
  getClubShips,
  getClubInfo,
  getClubLevel,
  getClubStatus,
} from './clubs.service.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { clubsLimiter } from '../../lib/http/rate-limit.js';
import { BadGateway, NotFound, ServiceUnavailable } from '../../lib/errors.js';

const router = express.Router();
router.use(requireAuth, clubsLimiter);

const toLink = (value) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
};

const describeMembership = (membership, user) => {
  if (!membership) {
    return {
      club: null,
      message: 'No club is connected to your account.',
    };
  }

  let metadata = membership.metadata;
  if (typeof metadata === 'string') {
    try {
      metadata = JSON.parse(metadata);
    } catch {
      metadata = null;
    }
  }

  return {
    club: {
      name: membership.club_name,
      displayName: membership.display_name || membership.club_name,
      country: membership.country,
      role: membership.role === 'leader' && !user.hackclub_id ? 'member' : membership.role,
      leaderNeedsHackClub: membership.role === 'leader' && !user.hackclub_id,
      isPrimary: membership.is_primary,
      lastVerifiedAt: membership.last_verified_at,
      metadata: metadata
        ? {
            attendees: metadata['Est. # of Attendees'],
            meetingDays: metadata.call_meeting_days,
            meetingLength: metadata.call_meeting_length,
            status: metadata.club_status,
            level: metadata.level,
          }
        : null,
    },
  };
};

router.get('/me', async (req, res) => {
  const { user } = req;
  const membership = await refreshMembershipIfStale(user.id, 24);
  res.status(200).json({ success: true, data: describeMembership(membership, user) });
});

router.post('/refresh', async (req, res) => {
  const { user } = req;
  const { failed } = await syncClubMembership(user.id);
  if (failed) {
    throw new ServiceUnavailable("Couldn't check your club right now. Please try again in a few minutes.");
  }
  const membership = await getUserPrimaryMembership(user.id);
  res.status(200).json({ success: true, data: describeMembership(membership, user) });
});

router.get('/me/details', async (req, res) => {
  const { user } = req;

  const membership = await getUserPrimaryMembership(user.id);
  if (!membership) {
    throw new NotFound('No club is connected to your account.');
  }

  const [info, level, status] = await Promise.all([
    getClubInfo(membership.club_name),
    getClubLevel(membership.club_name),
    getClubStatus(membership.club_name),
  ]);

  res.status(200).json({
    success: true,
    data: {
      clubName: membership.club_name,
      displayName: membership.display_name,
      role: membership.role,
      info: info
        ? {
            attendees: info['Est. # of Attendees'],
            meetingDays: info.call_meeting_days,
            meetingLength: info.call_meeting_length,
            country: info.venue_address_country,
          }
        : null,
      level,
      status,
    },
  });
});

router.get('/me/ships', async (req, res) => {
  const { user } = req;

  const membership = await getUserPrimaryMembership(user.id);
  if (!membership) {
    throw new NotFound('No club is connected to your account.');
  }

  const ships = await getClubShips(membership.club_name);
  if (!ships) {
    throw new BadGateway("Couldn't load your club's ships right now. Please try again later.");
  }

  res.status(200).json({
    success: true,
    data: {
      clubName: membership.club_name,
      ships: ships.map((ship) => ({
        id: ship.id,
        ysws: ship.fields?.YSWS || null,
        codeUrl: toLink(ship.fields?.['Code URL']),
        playUrl: toLink(ship.fields?.['Playable URL']),
      })),
    },
  });
});

export default router;
