import { request } from './client.js';

const post = (path, body, fallback) => request(`/admin${path}`, { method: 'POST', body, fallback });

export const getAnalytics = () => post('/analytics');

export const getSandboxStats = () => post('/sandbox-stats');

export const getStats = (days) => post('/stats', { days });

export const getUsage = (days) => post('/usage', { days });

export const listUsers = () => post('/users');

export const listSpaces = () => post('/spaces');

export const deleteSpace = (spaceId) => post(`/spaces/${spaceId}/delete`, undefined, `Couldn't delete space #${spaceId}.`);

export const manageUser = (userId, action, body) => post(`/users/${userId}/${action}`, body, 'Something went wrong.');

export const listAllRoles = () => post('/roles');

export const roleAction = (path, body = {}) => post(`/roles${path}`, body, 'Something went wrong.');

export const roleInviteAction = (path, body = {}) => post(`/role-invites${path}`, body, 'Something went wrong.');

export const getHackatimeReport = (filters) => post('/hackatime', filters, 'Failed to load Hackatime time');

export const importHackatime = (retryFailed) => post('/hackatime/import', { retryFailed }, 'Import failed');

export const recalculateHackatime = (body) => post('/hackatime/recalculate', body, 'Something went wrong');

export const getLogs = (filters) => post('/logs', filters);

export const listSpaceTypes = () => post('/space-types', undefined, 'Failed to load space types');

export const rebuildTemplates = (type) => post('/templates/rebuild', type ? { type } : {});
