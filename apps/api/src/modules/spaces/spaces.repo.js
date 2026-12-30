import pg from '../../lib/db.js';

export const findSpaceById = (spaceId) => pg('spaces').where('id', spaceId).first();

export const deleteSpaceRow = (space) =>
  pg.transaction(async (trx) => {
    await trx('deleted_spaces')
      .insert({
        space_id: space.id,
        user_id: space.user_id,
        type: space.type,
        name: space.name,
        sandbox_name: space.sandbox_name,
        created_at: space.created_at,
      })
      .onConflict('space_id')
      .ignore();
    await trx('spaces').where('id', space.id).delete();
  });

export const findOwnedSpace = (userId, spaceId) => pg('spaces').where('id', spaceId).where('user_id', userId).first();

export const findOpenableSpace = (userId, spaceId) =>
  pg('spaces').where({ id: spaceId, user_id: userId }).where('creating', false).first();

export const touchLastOpened = (spaceId) => pg('spaces').where('id', spaceId).update({ last_opened_at: new Date() });

export const toggleOwnedFavorite = async (userId, spaceId) => {
  const [updated] = await pg('spaces')
    .where({ id: spaceId, user_id: userId, locked_at: null })
    .update({ is_favorite: pg.raw('not is_favorite') })
    .returning(['id', 'is_favorite']);
  return updated;
};

export const renameOwnedSpace = async (userId, spaceId, name) => {
  const [updated] = await pg('spaces')
    .where({ id: spaceId, user_id: userId, locked_at: null })
    .update({ name })
    .returning(['id', 'name']);
  return updated;
};

export const listUserSpaceRows = (userId) =>
  pg('spaces')
    .where('user_id', userId)
    .where('creating', false)
    .select([
      'id',
      'sandbox_name',
      'type',
      'region',
      'description',
      'access_url',
      'ticket_login',
      'created_at',
      'running',
      'is_favorite',
      'last_opened_at',
      'name',
      'workspace_dir',
      'locked_at',
      'locked_reason',
      'started_at',
      'last_active_at',
      'update_ready_at',
      'reserved_at',
      'transition',
    ]);

export const listRunningSpacesOf = (userId) =>
  pg('spaces').where({ user_id: userId, running: true }).select(['id', 'sandbox_name', 'type', 'locked_at']);
