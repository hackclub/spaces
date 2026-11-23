import { request } from './client.js';

const call = (method, path, body, fallback) => request(`/admin${path}`, { method, body, fallback });

const post = (path, body, fallback) => call('POST', path, body, fallback);

const query = (params = {}) => {
  const search = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''),
  );
  return search.size ? `?${search}` : '';
};

const get = (path, params, fallback) => request(`/admin${path}${query(params)}`, { fallback });

export const getAnalytics = () => get('/analytics');

export const getSandboxStats = () => get('/sandbox-stats');

export const getStats = (days) => get('/stats', { days });

export const getUsage = (days) => get('/usage', { days });

const allPages = async (path) => {
  const rows = [];
  let cursor = null;
  do {
    const page = await get(path, { cursor, limit: 500 });
    rows.push(...page.data);
    cursor = page.next_cursor;
  } while (cursor);
  return { success: true, data: rows };
};

export const listUsers = () => allPages('/users');

export const listSpaces = () => allPages('/spaces');

export const deleteSpace = (spaceId) =>
  call('DELETE', `/spaces/${spaceId}`, undefined, `Couldn't delete space #${spaceId}.`);

const USER_ACTIONS = {
  update: (userId) => ['PATCH', `/users/${userId}`],
  delete: (userId) => ['DELETE', `/users/${userId}`],
};

export const manageUser = (userId, action, body) => {
  const [method, path] = USER_ACTIONS[action]?.(userId) ?? ['POST', `/users/${userId}/${action}`];
  return call(method, path, body, 'Something went wrong.');
};

export const listAllRoles = () => get('/roles');

/** @type {[RegExp, (match: RegExpMatchArray, body: any) => string[]][]} */
const ROLE_ACTIONS = [
  [/^$/, () => ['GET', '/roles']],
  [/^\/create$/, () => ['POST', '/roles']],
  [/^\/(\d+)\/update$/, ([, id]) => ['PATCH', `/roles/${id}`]],
  [/^\/(\d+)\/delete$/, ([, id]) => ['DELETE', `/roles/${id}`]],
  [/^\/(\d+)\/members$/, ([, id]) => ['GET', `/roles/${id}/members`]],
  [/^\/(\d+)\/members\/add$/, ([, id]) => ['POST', `/roles/${id}/members`]],
  [/^\/(\d+)\/members\/remove$/, ([, id], body) => ['DELETE', `/roles/${id}/members/${body.userId}`]],
];

export const roleAction = (path, body = {}) => {
  for (const [pattern, target] of ROLE_ACTIONS) {
    const match = path.match(pattern);
    if (!match) continue;
    const [method, url] = target(match, body);
    return call(method, url, method === 'GET' || method === 'DELETE' ? undefined : body, 'Something went wrong.');
  }
  return post(`/roles${path}`, body, 'Something went wrong.');
};

export const roleInviteAction = (path, body = {}) =>
  path === '/set'
    ? call('PUT', '/role-invites', body, 'Something went wrong.')
    : get('/role-invites', undefined, 'Something went wrong.');

export const getHackatimeReport = (filters = {}) =>
  get(
    '/hackatime',
    { ...filters, days: filters.days === null ? 'all' : filters.days },
    'Failed to load Hackatime time',
  );

export const recalculateHackatime = (body) => post('/hackatime/recalculate', body, 'Something went wrong');

export const getLogs = (filters) => get('/logs', filters);

export const listSpaceTypes = () => get('/space-types', undefined, 'Failed to load space types');

export const rebuildTemplates = (type) => post('/templates/rebuild', type ? { type } : {});
