import pg from '../../lib/db.js';

export const findSpaceById = (spaceId) => pg('spaces').where('id', spaceId).first();

export const findOwnedSpace = (userId, spaceId) => pg('spaces')
  .where('id', spaceId)
  .where('user_id', userId)
  .first();

export const findOpenableSpace = (userId, spaceId) => pg('spaces')
  .where({ id: spaceId, user_id: userId })
  .where('creating', false)
  .first();

export const touchLastOpened = (spaceId) => pg('spaces').where('id', spaceId).update({ last_opened_at: new Date() });

export const setFavorite = async (spaceId, isFavorite) => {
  const [updated] = await pg('spaces')
    .where({ id: spaceId })
    .update({ is_favorite: isFavorite })
    .returning(['id', 'is_favorite']);
  return updated;
};

export const renameOwnedSpace = async (userId, spaceId, name) => {
  const [updated] = await pg('spaces')
    .where({ id: spaceId, user_id: userId })
    .update({ name })
    .returning(['id', 'name']);
  return updated;
};

export const listUserSpaceRows = (userId) => pg('spaces')
  .where('user_id', userId)
  .where('creating', false)
  .select(['id', 'container_id', 'type', 'description', 'image', 'port', 'access_url', 'ticket_login', 'created_at', 'running', 'is_favorite', 'last_opened_at', 'name', 'workspace_dir', 'locked_at', 'locked_reason']);

export const listSpacesByUserId = (userId) => pg('spaces')
  .where('user_id', userId)
  .select(['id', 'container_id', 'type', 'description', 'image', 'port', 'access_url', 'created_at', 'updated_at']);

export const setSpaceGithubExpiry = (spaceId, expiresAt) => pg('spaces')
  .where('id', spaceId)
  .update({ github_token_expires_at: expiresAt });

const signedInSpaces = () => pg('spaces')
  .where('running', true)
  .whereNotNull('github_token_expires_at');

export const listSignedInSpaces = (userId) => signedInSpaces()
  .where('user_id', userId)
  .select(['id', 'container_id', 'type', 'github_token_expires_at']);

export const listResignableSpaces = (userId) => signedInSpaces()
  .where({ user_id: userId, github_sign_in: true })
  .whereNull('locked_at')
  .select(['id', 'container_id', 'type', 'github_token_expires_at']);

export const listUsersWithExpiringGithub = async (before) => {
  const rows = await signedInSpaces()
    .where('github_sign_in', true)
    .whereNull('locked_at')
    .where('github_token_expires_at', '<', before)
    .distinct('user_id');
  return rows.map((row) => row.user_id);
};
