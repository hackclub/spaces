import { api, flatten, unwrap } from './client.js';

const space = (spaceId) => ({ params: { path: { spaceId } } });

export const listSpaces = () => flatten(unwrap(api.GET('/spaces')));

export const listSpaceTypes = () => flatten(unwrap(api.GET('/spaces/types')));

/** @param {import('./client.js').BodyOf<'/spaces', 'post'>} body */
export const createSpace = (body) => flatten(unwrap(api.POST('/spaces', { body })));

/**
 * @param {number} spaceId
 * @param {string} name
 */
export const renameSpace = (spaceId, name) =>
  flatten(unwrap(api.PATCH('/spaces/{spaceId}', { ...space(spaceId), body: { name } })));

/** @param {number} spaceId */
export const openSpace = (spaceId) => flatten(unwrap(api.POST('/spaces/{spaceId}/open', space(spaceId))));

/** @param {number} spaceId */
export const toggleFavorite = (spaceId) => flatten(unwrap(api.POST('/spaces/{spaceId}/favorite', space(spaceId))));

/** @param {number} spaceId */
export const startSpace = (spaceId) => flatten(unwrap(api.POST('/spaces/{spaceId}/start', space(spaceId))));

/** @param {number} spaceId */
export const stopSpace = (spaceId) => flatten(unwrap(api.POST('/spaces/{spaceId}/stop', space(spaceId))));

/** @param {number} spaceId */
export const getSpaceStatus = (spaceId) => flatten(unwrap(api.GET('/spaces/{spaceId}/status', space(spaceId))));

/** @param {number} spaceId */
export const deleteSpace = (spaceId) =>
  flatten(
    unwrap(api.DELETE('/spaces/{spaceId}', space(spaceId)), "Couldn't delete this space. Try again in a moment."),
  );
