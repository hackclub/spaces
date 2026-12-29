/** @type {number} */
export const PAGE_SIZE = 100;
export const VERIFIED_STATUSES = ['verified', 'verified_eligible', 'verified_but_over_18'];

export const time = (value) => (value ? new Date(value).getTime() : 0);
export const lastOpened = (space) => space.last_opened_at || space.started_at;
export { formatDate, formatDateTime } from '../dates.js';

export function formatHours(hours = 0) {
  return hours < 1 ? `${Math.round(hours * 60)} min` : `${hours.toFixed(1)} h`;
}

export function matches(search, values) {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  return values.some((value) => value != null && String(value).toLowerCase().includes(needle));
}

export const keepShown = (selected, shown) => {
  const kept = shown.filter((space) => selected.has(space.id)).map((space) => space.id);
  return kept.length === selected.size ? selected : new Set(kept);
};

export const looksLikeAddress = (search) => /:\/\/|vercel(\.|\[\.\])run/i.test(search);

export function isInactive(space, inactiveDays) {
  const cutoff = Date.now() - (inactiveDays ?? 90) * 24 * 60 * 60 * 1000;
  return !space.running && time(lastOpened(space) || space.created_at) < cutoff;
}

export const userFilters = {
  all: () => true,
  staff: (user) => user.is_superadmin || user.roles?.length > 0,
  superadmins: (user) => user.is_superadmin,
  suspended: (user) => Boolean(user.suspended_at),
  beta: (user) => user.beta_access || user.is_superadmin,
  leaders: (user) => user.club_leader,
  members: (user) => user.in_club && !user.club_leader,
  verified: (user) => VERIFIED_STATUSES.includes(user.hackclub_verification_status),
  linked: (user) => user.hackclub_linked,
  unlinked: (user) => !user.hackclub_linked,
  running: (user) => user.runningCount > 0,
  withSpaces: (user) => user.spaceCount > 0,
  noSpaces: (user) => user.spaceCount === 0,
};

export const userSorts = {
  newest: (a, b) => b.id - a.id,
  oldest: (a, b) => a.id - b.id,
  active: (a, b) => time(b.last_active) - time(a.last_active),
  spaces: (a, b) => b.spaceCount - a.spaceCount || b.id - a.id,
  storage: (a, b) => b.storageBytes - a.storageBytes || b.id - a.id,
  username: (a, b) => (a.username || '').localeCompare(b.username || ''),
};

export const spaceStatuses = {
  all: () => true,
  running: (space) => space.running,
  stopped: (space) => !space.running,
  locked: (space) => Boolean(space.locked_at),
  favorite: (space) => space.is_favorite,
  inactive: isInactive,
  never: (space) => !lastOpened(space),
};

export const spaceSorts = {
  newest: (a, b) => b.id - a.id,
  oldest: (a, b) => a.id - b.id,
  opened: (a, b) => time(lastOpened(b)) - time(lastOpened(a)),
  owner: (a, b) => (a.username || '').localeCompare(b.username || '') || b.id - a.id,
  type: (a, b) => (a.type || '').localeCompare(b.type || '') || b.id - a.id,
};
