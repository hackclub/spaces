import { api, failure, send, unwrap } from './client.js';

const FALLBACK = 'Something went wrong.';
const space = (spaceId) => ({ params: { path: { spaceId } } });

const ACTIONS = {
  /** @param {number} spaceId @param {import('./client.js').BodyOf<'/admin/moderation/spaces/{spaceId}/lock', 'post'>} body */
  lock: (spaceId, body) => api.POST('/admin/moderation/spaces/{spaceId}/lock', { ...space(spaceId), body }),
  /** @param {number} spaceId @param {import('./client.js').BodyOf<'/admin/moderation/spaces/{spaceId}/unlock', 'post'>} body */
  unlock: (spaceId, body) => api.POST('/admin/moderation/spaces/{spaceId}/unlock', { ...space(spaceId), body }),
  /** @param {number} spaceId @param {import('./client.js').BodyOf<'/admin/moderation/spaces/{spaceId}/hackatime-stats', 'post'>} body */
  'hackatime-stats': (spaceId, body) =>
    api.POST('/admin/moderation/spaces/{spaceId}/hackatime-stats', { ...space(spaceId), body }),
};

/**
 * @template {keyof typeof ACTIONS} A
 * @param {number} spaceId
 * @param {A} action
 * @param {Parameters<(typeof ACTIONS)[A]>[1]} [body]
 */
export const moderate = (spaceId, action, body) =>
  unwrap(ACTIONS[action](spaceId, /** @type {any} */ (body ?? {})), FALLBACK);

/**
 * @param {number} spaceId
 * @param {string} dir
 */
export const listFiles = (spaceId, dir) =>
  unwrap(api.POST('/admin/moderation/spaces/{spaceId}/files', { ...space(spaceId), body: { path: dir } }), FALLBACK);

/**
 * @param {number} spaceId
 * @param {string} file
 */
export const readFile = async (spaceId, file) => {
  const body = await unwrap(
    api.POST('/admin/moderation/spaces/{spaceId}/file', { ...space(spaceId), body: { path: file } }),
    FALLBACK,
  );
  return /** @type {Exclude<typeof body, string>} */ (body);
};

/**
 * @param {number} spaceId
 * @param {string} reason
 */
export const openFullAccess = (spaceId, reason) =>
  unwrap(api.POST('/admin/moderation/spaces/{spaceId}/full-access', { ...space(spaceId), body: { reason } }), FALLBACK);

/** @param {number} spaceId */
export const release = (spaceId) =>
  unwrap(api.POST('/admin/moderation/spaces/{spaceId}/release', space(spaceId)), FALLBACK);

/**
 * @param {number} spaceId
 * @param {string} file
 */
export async function downloadFile(spaceId, file) {
  const response = await send(`/admin/moderation/spaces/${spaceId}/file`, {
    method: 'POST',
    body: { path: file, download: true },
  });
  if (!response.ok) throw await failure(response);
  return response.blob();
}
