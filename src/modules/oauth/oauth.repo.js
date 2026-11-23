import pg from '../../lib/db.js';

export const deleteStatesOlderThan = (cutoff) => pg('oauth_states').where('created_at', '<', cutoff).delete();

export const insertState = (state) => pg('oauth_states').insert(state);

export const findHackclubState = (state) => pg('oauth_states')
  .where({ state })
  .where((query) => query.whereNull('mode').orWhereNotIn('mode', ['hackatime', 'github']))
  .first();

export const deleteState = (state) => pg('oauth_states').where({ state }).delete();

export const takeState = async (state, mode, fields) => {
  const [row] = await pg('oauth_states')
    .where({ state, mode })
    .delete()
    .returning(fields);
  return row;
};

export const findHackatimeToken = (userId) => pg('users').where({ id: userId }).first('hackatime_token');

export const saveHackatimeLink = (userId, link) => pg('users').where({ id: userId }).update(link);

export const clearHackatimeLink = (userId) => pg('users').where({ id: userId }).update({
  hackatime_api_key: null,
  hackatime_user_id: null,
  hackatime_token: null,
  hackatime_linked_at: null
});

export const updateHackatimeKey = (userId, key) => pg('users').where({ id: userId }).update({ hackatime_api_key: key });

export const dropHackatimeToken = (userId) => pg('users').where({ id: userId }).update({ hackatime_token: null, hackatime_linked_at: null });

const GITHUB_LINK_COLUMNS = [
  'id',
  'github_token',
  'github_refresh_token',
  'github_token_expires_at',
  'github_refresh_token_expires_at',
  'github_user_id',
  'github_username',
  'github_linked_at'
];

const GITHUB_TOKENS_CLEARED = {
  github_token: null,
  github_refresh_token: null,
  github_token_expires_at: null,
  github_refresh_token_expires_at: null
};

const GITHUB_REFRESH_LOCK = 7302;

export const findGithubLink = (userId, db = pg) => db('users').where({ id: userId }).first(GITHUB_LINK_COLUMNS);

export const lockGithubLink = (trx, userId) => trx.raw('select pg_advisory_xact_lock(?, ?)', [GITHUB_REFRESH_LOCK, userId]);

export const saveGithubLink = (userId, link, db = pg) => db('users').where({ id: userId }).update(link);

export const clearGithubLink = (userId) => pg('users').where({ id: userId }).update({
  ...GITHUB_TOKENS_CLEARED,
  github_user_id: null,
  github_username: null,
  github_linked_at: null
});

export const dropGithubTokens = (userId, db = pg) => db('users').where({ id: userId }).update(GITHUB_TOKENS_CLEARED);

export const dropGithubTokensIfUnchanged = (userId, storedToken) => pg('users')
  .where({ id: userId, github_token: storedToken })
  .update(GITHUB_TOKENS_CLEARED);

export const updateGithubUsername = (userId, login) => pg('users').where({ id: userId }).update({ github_username: login });
