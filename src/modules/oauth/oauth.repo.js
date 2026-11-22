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

export const saveGithubLink = (userId, link) => pg('users').where({ id: userId }).update(link);

export const clearGithubLink = (userId) => pg('users').where({ id: userId }).update({
  github_token: null,
  github_user_id: null,
  github_username: null,
  github_linked_at: null
});

export const updateGithubUsername = (userId, login) => pg('users').where({ id: userId }).update({ github_username: login });
