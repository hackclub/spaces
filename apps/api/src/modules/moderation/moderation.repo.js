import pg from '../../lib/db.js';

export const updateSpace = (spaceId, fields) => pg('spaces').where('id', spaceId).update(fields);

export const clearSpaceLock = (spaceId) =>
  updateSpace(spaceId, { locked_at: null, locked_reason: null, locked_by: null });

export const setHackatimeExcluded = (spaceId, excluded) => updateSpace(spaceId, { hackatime_excluded: excluded });
