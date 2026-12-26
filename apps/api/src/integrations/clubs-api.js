import { config } from '../lib/config.js';
import { httpRequest } from '../lib/http-client.js';
import { logger } from '../lib/logger.js';

const CLUBS_API_BASE = 'https://clubapi.hackclub.com';

const clubInfoCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

const remember = (key, data) => {
  clubInfoCache.delete(key);
  clubInfoCache.set(key, { data, timestamp: Date.now() });
  if (clubInfoCache.size > CACHE_MAX_ENTRIES) {
    clubInfoCache.delete(clubInfoCache.keys().next().value);
  }
};

async function callClubsAPI(path, params = {}, requireAuth = true) {
  const url = new URL(`${CLUBS_API_BASE}${path}`);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null) {
      url.searchParams.set(k, v);
    }
  });

  /** @type {Record<string, string>} */
  const headers = {};
  if (requireAuth) {
    if (!config.clubsApi.apiKey) {
      throw new Error('Clubs API key not configured');
    }
    headers['Authorization'] = config.clubsApi.apiKey;
  }

  const resp = await httpRequest(url.toString(), { headers, retries: 1 });

  if (!resp.ok) {
    if (resp.status === 404) {
      return null;
    }
    throw new Error(`Clubs API error: ${resp.status}`);
  }

  const contentType = resp.headers.get('content-type');
  if (!contentType || !contentType.includes('application/json')) {
    const text = (await resp.text()).trim();
    if (!text || text.toLowerCase().includes('not found')) {
      return null;
    }
    return { _plainText: text };
  }

  return resp.json();
}

export const fetchClubByName = (clubName) => callClubsAPI('/club', { name: clubName }, false);

export async function checkLeaderStatus(email) {
  if (!email) {
    return { isLeader: false, clubName: null };
  }

  try {
    const result = await callClubsAPI('/leader', { email }, true);
    if (result?.error) {
      throw new Error(`Clubs API: ${result.error}`);
    }

    if (result?.club_name) {
      return { isLeader: true, clubName: result.club_name };
    }

    if (result?.leader === true) {
      return { isLeader: true, clubName: null };
    }

    return { isLeader: false, clubName: null };
  } catch (error) {
    logger.error('Error checking leader status', { err: error });
    return { isLeader: false, clubName: null, failed: true };
  }
}

export async function checkMemberStatus(email) {
  if (!email) {
    return { isMember: false, clubName: null };
  }

  try {
    const result = await callClubsAPI('/member/email', { email }, true);
    if (result?.error) {
      throw new Error(`Clubs API: ${result.error}`);
    }

    if (!result || !result.club_name) {
      return { isMember: false, clubName: null };
    }

    return { isMember: true, clubName: result.club_name };
  } catch (error) {
    logger.error('Error checking member status', { err: error });
    return { isMember: false, clubName: null, failed: true };
  }
}

export async function checkClubAffiliation(email) {
  if (!email) {
    return { affiliated: false, role: null, clubName: null };
  }

  const leader = await checkLeaderStatus(email);
  if (leader.isLeader && leader.clubName) {
    return { affiliated: true, role: 'leader', clubName: leader.clubName };
  }

  const member = await checkMemberStatus(email);
  if (member.isMember && member.clubName && !leader.failed) {
    return { affiliated: true, role: 'member', clubName: member.clubName };
  }

  return { affiliated: false, role: null, clubName: null, failed: Boolean(leader.failed || member.failed) };
}

export async function getClubShips(clubName) {
  if (!clubName) {
    return [];
  }

  const cacheKey = `ships:${clubName}`;
  const cached = clubInfoCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const ships = (await callClubsAPI('/ships', { club_name: clubName }, false)) ?? [];
    if (!Array.isArray(ships)) {
      throw new Error(`Clubs API sent ships that aren't a list: ${JSON.stringify(ships).slice(0, 200)}`);
    }

    remember(cacheKey, ships);

    return ships;
  } catch (error) {
    logger.error('Error fetching club ships', { err: error });
    return cached?.data ?? null;
  }
}

export async function getClubInfo(clubName) {
  if (!clubName) {
    return null;
  }

  const cacheKey = `info:${clubName}`;
  const cached = clubInfoCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const info = await callClubsAPI('/club', { name: clubName }, true);

    if (info) {
      remember(cacheKey, info);
    }

    return info;
  } catch (error) {
    logger.error('Error fetching club info', { err: error });
    return cached?.data || null;
  }
}

export async function getClubLevel(clubName) {
  if (!clubName) {
    return null;
  }

  try {
    const result = await callClubsAPI('/level', { club_name: clubName }, false);
    return result?.level || null;
  } catch (error) {
    logger.error('Error fetching club level', { err: error });
    return null;
  }
}

export async function getClubStatus(clubName) {
  if (!clubName) {
    return null;
  }

  try {
    const result = await callClubsAPI('/status', { club_name: clubName }, false);
    return result?.status || null;
  } catch (error) {
    logger.error('Error fetching club status', { err: error });
    return null;
  }
}
