import { request } from './client.js';

export const listSpaces = () => request('/spaces/list');

export const listSpaceTypes = () => request('/spaces/types');

export const createSpace = (body) => request('/spaces/create', { method: 'POST', body });

export const renameSpace = (spaceId, name) => request(`/spaces/${spaceId}/rename`, { method: 'POST', body: { name } });

export const openSpace = (spaceId) => request(`/spaces/${spaceId}/open`, { method: 'POST' });

export const toggleFavorite = (spaceId) => request(`/spaces/${spaceId}/favorite`, { method: 'POST' });

export const startSpace = (spaceId) => request(`/spaces/start/${spaceId}`, { method: 'POST' });

export const stopSpace = (spaceId) => request(`/spaces/stop/${spaceId}`, { method: 'POST' });

export const getSpaceStatus = (spaceId) => request(`/spaces/status/${spaceId}`);

export const deleteSpace = (spaceId) => request(`/spaces/delete/${spaceId}`, { method: 'DELETE', fallback: "Couldn't delete this space. Try again in a moment." });
