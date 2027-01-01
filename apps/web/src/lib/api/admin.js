import { api, unwrap } from './client.js';

/**
 * @template {keyof import('./client.js').paths} P
 * @template {keyof import('./client.js').paths[P]} M
 * @typedef {import('./client.js').BodyOf<P, M>} BodyOf
 */

const FALLBACK = 'Something went wrong.';

const userPath = (userId) => ({ params: { path: { userId } } });
const rolePath = (roleId) => ({ params: { path: { roleId } } });

export const getSignInEmails = () => unwrap(api.GET('/admin/sign-in-emails'));

export const getAnalytics = () => unwrap(api.GET('/admin/analytics'));

export const getSandboxStats = () => unwrap(api.GET('/admin/sandbox-stats'));

/** @param {7 | 30 | 90} days */
export const getStats = (days) => unwrap(api.GET('/admin/stats', { params: { query: { days } } }));

/** @param {1 | 7 | 30} days */
export const getUsage = (days) => unwrap(api.GET('/admin/usage', { params: { query: { days } } }));

export const listUnusualRuns = () => unwrap(api.GET('/admin/unusual-runs'));

/** @param {number} spaceId */
export const checkUnusualRuns = (spaceId) =>
  unwrap(api.POST('/admin/unusual-runs/check', { body: { space_id: spaceId } }), FALLBACK);

export const countOrphanSnapshots = () => unwrap(api.GET('/admin/orphan-snapshots'));

export const deleteOrphanSnapshots = () => unwrap(api.POST('/admin/orphan-snapshots/delete'));

export const getMeasurements = (days) => unwrap(api.GET('/admin/measurements', { params: { query: { days } } }));

/**
 * @template T
 * @param {(cursor: number | string | undefined) => Promise<{ data: T[], next_cursor?: number | string | null }>} page
 */
const allPages = async (page) => {
  /** @type {T[]} */
  const rows = [];
  let cursor;
  do {
    const answer = await page(cursor);
    rows.push(...answer.data);
    cursor = answer.next_cursor ?? undefined;
  } while (cursor);
  return { success: /** @type {const} */ (true), data: rows };
};

/** @param {import('./client.js').QueryOf<'/admin/users', 'get'>} query */
export const listUsers = (query) => unwrap(api.GET('/admin/users', { params: { query } }), "Couldn't load the users.");

/** @param {import('./client.js').QueryOf<'/admin/users', 'get'>} query */
export const listEveryUser = (query) => allPages((cursor) => listUsers({ ...query, cursor, limit: 500 }));

/** @param {import('./client.js').QueryOf<'/admin/spaces', 'get'>} query */
export const listSpaces = (query) =>
  unwrap(api.GET('/admin/spaces', { params: { query } }), "Couldn't load the spaces.");

/** @param {string} q */
export const searchAdmin = (q) => unwrap(api.GET('/admin/search', { params: { query: { q } } }), "Couldn't search.");

/** @param {string} url */
export const traceSpaceAddress = (url) => unwrap(api.GET('/admin/space-addresses', { params: { query: { url } } }));

/** @param {number} spaceId */
export const deleteSpace = (spaceId) =>
  unwrap(
    api.DELETE('/admin/spaces/{spaceId}', { params: { path: { spaceId } } }),
    `Couldn't delete space #${spaceId}.`,
  );

const USER_ACTIONS = {
  /** @param {number} userId @param {BodyOf<'/admin/users/{userId}', 'patch'>} body */
  update: (userId, body) => api.PATCH('/admin/users/{userId}', { ...userPath(userId), body }),
  /** @param {number} userId */
  delete: (userId) => api.DELETE('/admin/users/{userId}', userPath(userId)),
  /** @param {number} userId @param {BodyOf<'/admin/users/{userId}/superadmin', 'post'>} body */
  superadmin: (userId, body) => api.POST('/admin/users/{userId}/superadmin', { ...userPath(userId), body }),
  /** @param {number} userId @param {BodyOf<'/admin/users/{userId}/beta', 'post'>} body */
  beta: (userId, body) => api.POST('/admin/users/{userId}/beta', { ...userPath(userId), body }),
  /** @param {number} userId */
  'sign-out': (userId) => api.POST('/admin/users/{userId}/sign-out', userPath(userId)),
  /** @param {number} userId */
  'stop-spaces': (userId) => api.POST('/admin/users/{userId}/stop-spaces', userPath(userId)),
  /** @param {number} userId @param {BodyOf<'/admin/users/{userId}/suspend', 'post'>} body */
  suspend: (userId, body) => api.POST('/admin/users/{userId}/suspend', { ...userPath(userId), body }),
  /** @param {number} userId */
  unsuspend: (userId) => api.POST('/admin/users/{userId}/unsuspend', userPath(userId)),
};

/**
 * @template {keyof typeof USER_ACTIONS} A
 * @param {number} userId
 * @param {A} action
 * @param {Parameters<(typeof USER_ACTIONS)[A]>[1]} [body]
 */
export const manageUser = (userId, action, body) =>
  unwrap(Promise.resolve(USER_ACTIONS[action](userId, /** @type {any} */ (body))), FALLBACK);

/** @param {number} userId @param {import('./client.js').QueryOf<'/admin/users/{userId}/timeline', 'get'>} query */
export const getTimeline = (userId, query) =>
  unwrap(
    api.GET('/admin/users/{userId}/timeline', { params: { path: { userId }, query } }),
    "Couldn't load the timeline.",
  );

/** @param {number} userId */
export const listNotes = (userId) =>
  unwrap(api.GET('/admin/users/{userId}/notes', userPath(userId)), "Couldn't load the notes.");

/** @param {number} userId @param {BodyOf<'/admin/users/{userId}/notes', 'post'>} body */
export const addNote = (userId, body) =>
  unwrap(api.POST('/admin/users/{userId}/notes', { ...userPath(userId), body }), "Couldn't add the note.");

/** @param {number} userId @param {number} noteId */
export const deleteNote = (userId, noteId) =>
  unwrap(
    api.DELETE('/admin/users/{userId}/notes/{noteId}', { params: { path: { userId, noteId } } }),
    "Couldn't delete the note.",
  );

export const listBlockedSignIns = () => unwrap(api.GET('/admin/blocked-sign-ins'));

/** @param {number} blockId */
export const deleteBlockedSignIn = (blockId) =>
  unwrap(api.DELETE('/admin/blocked-sign-ins/{blockId}', { params: { path: { blockId } } }), FALLBACK);

export const listAllRoles = () => unwrap(api.GET('/admin/roles'));

/** @type {[RegExp, (match: RegExpMatchArray, body: any) => Promise<any>][]} */
const ROLE_ACTIONS = [
  [/^$/, () => api.GET('/admin/roles')],
  [/^\/create$/, (match, body) => api.POST('/admin/roles', { body })],
  [/^\/(\d+)\/update$/, ([, id], body) => api.PATCH('/admin/roles/{roleId}', { ...rolePath(Number(id)), body })],
  [/^\/(\d+)\/delete$/, ([, id]) => api.DELETE('/admin/roles/{roleId}', rolePath(Number(id)))],
  [/^\/(\d+)\/members$/, ([, id]) => api.GET('/admin/roles/{roleId}/members', rolePath(Number(id)))],
  [
    /^\/(\d+)\/members\/add$/,
    ([, id], body) => api.POST('/admin/roles/{roleId}/members', { ...rolePath(Number(id)), body }),
  ],
  [
    /^\/(\d+)\/members\/remove$/,
    ([, id], body) =>
      api.DELETE('/admin/roles/{roleId}/members/{userId}', {
        params: { path: { roleId: Number(id), userId: body.userId } },
      }),
  ],
];

/**
 * @param {string} path
 * @param {any} [body]
 */
export const roleAction = (path, body = {}) => {
  for (const [pattern, call] of ROLE_ACTIONS) {
    const match = path.match(pattern);
    if (match) return unwrap(call(match, body), FALLBACK);
  }
  return Promise.reject(new Error(`Unknown role action ${path}`));
};

export const listRoleInvites = () => unwrap(api.GET('/admin/role-invites'), FALLBACK);

/** @param {BodyOf<'/admin/role-invites', 'put'>} body */
export const setRoleInvite = (body) => unwrap(api.PUT('/admin/role-invites', { body }), FALLBACK);

/** @param {{ days?: number | null, [key: string]: unknown }} [filters] */
export const getHackatimeReport = (filters = {}) =>
  unwrap(
    api.GET('/admin/hackatime', {
      params: { query: /** @type {any} */ ({ ...filters, days: filters.days === null ? 'all' : filters.days }) },
    }),
    'Failed to load Hackatime time',
  );

/** @param {BodyOf<'/admin/hackatime/recalculate', 'post'>} body */
export const recalculateHackatime = (body) =>
  unwrap(api.POST('/admin/hackatime/recalculate', { body }), 'Something went wrong');

/** @param {Record<string, unknown>} [filters] */
export const getLogs = (filters = {}) =>
  unwrap(
    api.GET('/admin/logs', {
      params: {
        query: /** @type {any} */ (
          Object.fromEntries(
            Object.entries(filters).filter(([, value]) => value !== undefined && value !== null && value !== ''),
          )
        ),
      },
    }),
  );

export const listEvents = () => unwrap(api.GET('/admin/events'), 'Failed to load events');

/** @param {BodyOf<'/admin/events', 'post'>} body */
export const createEvent = (body) => unwrap(api.POST('/admin/events', { body }), FALLBACK);

/**
 * @param {string} eventId
 * @param {BodyOf<'/admin/events/{eventId}', 'patch'>} body
 */
export const updateEvent = (eventId, body) =>
  unwrap(api.PATCH('/admin/events/{eventId}', { params: { path: { eventId } }, body }), FALLBACK);

/** @param {string} eventId */
export const listEventAttendees = (eventId) =>
  unwrap(api.GET('/admin/events/{eventId}/attendees', { params: { path: { eventId } } }), 'Failed to load attendees');

/**
 * @param {string} eventId
 * @param {number} userId
 */
export const removeEventAttendee = (eventId, userId) =>
  unwrap(api.DELETE('/admin/events/{eventId}/attendees/{userId}', { params: { path: { eventId, userId } } }), FALLBACK);

/** @param {string} eventId */
export const deleteEvent = (eventId) =>
  unwrap(api.DELETE('/admin/events/{eventId}', { params: { path: { eventId } } }), FALLBACK);

/**
 * @param {string} eventId
 * @param {number} userId
 */
export const restoreEventAttendee = (eventId, userId) =>
  unwrap(
    api.POST('/admin/events/{eventId}/attendees/{userId}/restore', { params: { path: { eventId, userId } } }),
    FALLBACK,
  );

export const listSpaceTypes = () => unwrap(api.GET('/admin/space-types'), 'Failed to load space types');

/**
 * @param {string} type
 * @param {boolean} beta
 */
export const setSpaceTypeBeta = (type, beta) =>
  unwrap(api.POST('/admin/space-types/{type}/beta', { params: { path: { type } }, body: { beta } }), FALLBACK);

export const setSpaceTypePrebuiltImage = (type, enabled) =>
  unwrap(
    api.POST('/admin/space-types/{type}/prebuilt-image', { params: { path: { type } }, body: { enabled } }),
    FALLBACK,
  );

export const getDesktopImages = () => unwrap(api.GET('/admin/desktop-images'));

export const setDesktopImagesForEveryone = (enabled) =>
  unwrap(api.POST('/admin/desktop-images/for-everyone', { body: { enabled } }), FALLBACK);

/** @param {string} [type] */
export const rebuildTemplates = (type) => unwrap(api.POST('/admin/templates/rebuild', { body: type ? { type } : {} }));

export const listMcpTokens = () => unwrap(api.GET('/admin/mcp-tokens'));

export const listOthersMcpTokens = () => unwrap(api.GET('/admin/mcp-tokens/others'));

/** @param {{ name: string, days: 7 | 30 | 90, read_only: boolean }} body */
export const createMcpToken = (body) => unwrap(api.POST('/admin/mcp-tokens', { body }), "Couldn't create the token.");

/** @param {number} tokenId */
export const revokeMcpToken = (tokenId) =>
  unwrap(api.DELETE('/admin/mcp-tokens/{tokenId}', { params: { path: { tokenId } } }), "Couldn't revoke the token.");
