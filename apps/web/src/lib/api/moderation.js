import { failure, request, send } from './client.js';

const path = (spaceId, action) => `/admin/moderation/spaces/${spaceId}/${action}`;

export const moderate = (spaceId, action, body = {}) =>
  request(path(spaceId, action), { method: 'POST', body, fallback: 'Something went wrong.' });

export const listFiles = (spaceId, dir) => moderate(spaceId, 'files', { path: dir });

export const readFile = (spaceId, file) => moderate(spaceId, 'file', { path: file });

export const openFullAccess = (spaceId, reason) => moderate(spaceId, 'full-access', { reason });

export const release = (spaceId) => moderate(spaceId, 'release', {});

export async function downloadFile(spaceId, file) {
  const response = await send(path(spaceId, 'file'), { method: 'POST', body: { path: file, download: true } });
  if (!response.ok) throw await failure(response);
  return response.blob();
}
