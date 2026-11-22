import express from 'express';
import { getUser } from '../../utils/user.js';
import {
  checkClubAffiliation,
  getOrCreateClubByName,
  linkUserToClub,
  getUserPrimaryMembership,
  getUserMemberships,
  refreshMembershipIfStale,
  getClubShips,
  getClubInfo,
  getClubLevel,
  getClubStatus,
  unlinkUserFromClub
} from '../../utils/clubs.js';
import { extractAuth } from '../../middlewares/auth.middleware.js';
import { clubsLimiter } from '../../middlewares/rate-limit.middleware.js';
import { BadGateway, BadRequest, Forbidden, HttpError, NotFound, ServiceUnavailable, Unauthorized } from '../../lib/errors.js';


const router = express.Router();
router.use(extractAuth);
router.use(clubsLimiter);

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

const signedInUser = async (req) => {
  if (!req.authToken) {
    throw new Unauthorized('Unauthorized');
  }
  const user = await getUser(req.authToken);
  if (!user) {
    throw new Unauthorized('Invalid authorization token');
  }
  return user;
};

router.get('/', (req, res) => {
  res.status(200).json({
    message: 'Clubs API Route'
  });
});

router.post('/link', async (req, res) => {
  const user = await signedInUser(req);

  const existingMembership = await getUserPrimaryMembership(user.id);
  if (existingMembership) {
    throw new BadRequest('You are already linked to a club. Unlink first to link to a different club.');
  }

  const { affiliated, role, clubName, failed } = await checkClubAffiliation(user.email);

  if (failed) {
    throw new ServiceUnavailable("Couldn't check your club right now. Please try again in a few minutes.");
  }

  if (!affiliated || !clubName) {
    throw new NotFound('No club found for your account. Make sure you are registered as a leader or member with your email.');
  }

  if (role === 'leader' && !user.hackclub_id) {
    throw new Forbidden('Club leaders need a Hack Club account. Link it in Settings, then link your club again.');
  }

  const club = await getOrCreateClubByName(clubName);
  if (!club) {
    throw new HttpError(500, 'Failed to create club record');
  }

  const source = role === 'leader' ? 'leader_email' : 'member_lookup';
  const membership = await linkUserToClub(user.id, club.id, role, source);

  res.status(200).json({
    success: true,
    message: `Successfully linked to club as ${role}`,
    data: {
      clubName: club.club_name,
      displayName: club.display_name,
      role: membership.role,
      linkedAt: membership.created_at
    }
  });
});

router.post('/unlink', async (req, res) => {
  const user = await signedInUser(req);

  const memberships = await getUserMemberships(user.id);
  if (memberships.length === 0) {
    throw new BadRequest('You are not linked to any club');
  }

  for (const membership of memberships) {
    await unlinkUserFromClub(user.id, membership.club_id);
  }

  res.status(200).json({
    success: true,
    message: 'Successfully unlinked from club'
  });
});

router.get('/me', async (req, res) => {
  const user = await signedInUser(req);

  const membership = await refreshMembershipIfStale(user.id, 24);

  if (!membership) {
    return res.status(200).json({
      success: true,
      data: {
        club: null,
        message: 'No club linked to your account'
      }
    });
  }

  let metadata = membership.metadata;
  if (typeof metadata === 'string') {
    try {
      metadata = JSON.parse(metadata);
    } catch (e) {
      metadata = null;
    }
  }

  res.status(200).json({
    success: true,
    data: {
      club: {
        name: membership.club_name,
        displayName: membership.display_name || membership.club_name,
        country: membership.country,
        role: membership.role === 'leader' && !user.hackclub_id ? 'member' : membership.role,
        leaderNeedsHackClub: membership.role === 'leader' && !user.hackclub_id,
        isPrimary: membership.is_primary,
        lastVerifiedAt: membership.last_verified_at,
        metadata: metadata ? {
          attendees: metadata['Est. # of Attendees'],
          meetingDays: metadata.call_meeting_days,
          meetingLength: metadata.call_meeting_length,
          status: metadata.club_status,
          level: metadata.level
        } : null
      }
    }
  });
});

router.get('/me/details', async (req, res) => {
  const user = await signedInUser(req);

  const membership = await getUserPrimaryMembership(user.id);
  if (!membership) {
    throw new NotFound('No club linked to your account');
  }

  const [info, level, status] = await Promise.all([
    getClubInfo(membership.club_name),
    getClubLevel(membership.club_name),
    getClubStatus(membership.club_name)
  ]);

  res.status(200).json({
    success: true,
    data: {
      clubName: membership.club_name,
      displayName: membership.display_name,
      role: membership.role,
      info: info ? {
        attendees: info['Est. # of Attendees'],
        meetingDays: info.call_meeting_days,
        meetingLength: info.call_meeting_length,
        country: info.venue_address_country
      } : null,
      level,
      status
    }
  });
});

router.get('/me/ships', async (req, res) => {
  const user = await signedInUser(req);

  const membership = await getUserPrimaryMembership(user.id);
  if (!membership) {
    throw new NotFound('No club linked to your account');
  }

  const ships = await getClubShips(membership.club_name);
  if (!ships) {
    throw new BadGateway("Couldn't load your club's ships right now. Please try again later.");
  }

  res.status(200).json({
    success: true,
    data: {
      clubName: membership.club_name,
      ships: ships.map(ship => ({
        id: ship.id,
        ysws: ship.fields?.YSWS || null,
        codeUrl: toLink(ship.fields?.['Code URL']),
        playUrl: toLink(ship.fields?.['Playable URL'])
      }))
    }
  });
});

export default router;
