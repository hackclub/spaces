import { requestData } from './client.js';

export const listSpaces = () => requestData('/spaces/list');

export const listSpaceTypes = () => requestData('/spaces/types');

export const createSpace = (body) => requestData('/spaces/create', { method: 'POST', body });

export const renameSpace = (spaceId, name) => requestData(`/spaces/${spaceId}/rename`, { method: 'POST', body: { name } });

export const openSpace = (spaceId) => requestData(`/spaces/${spaceId}/open`, { method: 'POST' });

export const toggleFavorite = (spaceId) => requestData(`/spaces/${spaceId}/favorite`, { method: 'POST' });

export const startSpace = (spaceId) => requestData(`/spaces/start/${spaceId}`, { method: 'POST' });

export const stopSpace = (spaceId) => requestData(`/spaces/stop/${spaceId}`, { method: 'POST' });

export const getSpaceStatus = (spaceId) => requestData(`/spaces/status/${spaceId}`);

export const deleteSpace = (spaceId) => requestData(`/spaces/delete/${spaceId}`, { method: 'DELETE', fallback: "Couldn't delete this space. Try again in a moment." });
