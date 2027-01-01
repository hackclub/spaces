/** @type {number} */
export const PAGE_SIZE = 100;
export const VERIFIED_STATUSES = ['verified', 'verified_eligible', 'verified_but_over_18'];

export const lastOpened = (space) => space.last_opened_at || space.started_at;
export { formatDate, formatDateTime } from '../dates.js';

export function formatHours(hours = 0) {
  return hours < 1 ? `${Math.round(hours * 60)} min` : `${hours.toFixed(1)} h`;
}

export const SEARCH_MAX_LENGTH = 254;

export const keepShown = (selected, shown) => {
  const kept = shown.filter((space) => selected.has(space.id)).map((space) => space.id);
  return kept.length === selected.size ? selected : new Set(kept);
};

export const looksLikeAddress = (search) => /:\/\/|vercel(\.|\[\.\])run/i.test(search);

/** @type {Record<string, Record<string, boolean | number>>} */
export const userFilters = {
  all: {},
  staff: { superadmin_or_role: true },
  superadmins: { superadmin: true },
  suspended: { suspended: true },
  beta: { beta_tester: true },
  leaders: { club_leader: true },
  members: { in_club: true, club_leader: false },
  verified: { verified: true },
  linked: { hackclub_linked: true },
  unlinked: { hackclub_linked: false },
  running: { running: true },
  withSpaces: { spaces_from: 1 },
  noSpaces: { spaces_to: 0 },
};

const ROLE_FILTER = /^role:([1-9]\d{0,8})$/;

export const isUserFilter = (filter) => Object.hasOwn(userFilters, filter) || ROLE_FILTER.test(filter);

export const userSorts = ['newest', 'oldest', 'active', 'spaces', 'storage', 'username'];
export const spaceStatuses = ['all', 'running', 'stopped', 'locked', 'favorite', 'inactive', 'never'];
export const spaceSorts = ['newest', 'oldest', 'opened', 'owner', 'type'];

const searchFor = (text) => {
  const search = text.trim().slice(0, SEARCH_MAX_LENGTH);
  return search ? { search, match: 'shown' } : {};
};

export const userQuery = ({ search, filter, sort }) => {
  const role = filter.match(ROLE_FILTER);
  return { ...searchFor(search), ...(role ? { role_id: Number(role[1]) } : userFilters[filter]), sort };
};

export const spaceQuery = ({ search, type, status, sort }) => ({
  ...searchFor(search),
  ...(type === 'all' ? {} : { type }),
  ...(status === 'all' ? {} : { status }),
  sort,
});

const inSeconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

export const warningsFrom = ({ failing, slow }) => [
  ...failing.map(({ place }) => ({
    text: `Spaces aren't starting in ${place}${place.endsWith('.') ? '' : '.'}`,
    failing: true,
  })),
  ...slow.map(({ kind, place, recent_ms: recent, usual_ms: usual }) => ({
    text: `${kind === 'create' ? 'Creating' : 'Starting'} VS Code spaces in ${place} is slow: ${inSeconds(recent)}, usually ${inSeconds(usual)}.`,
    failing: false,
  })),
];
