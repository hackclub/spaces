import pg from '../../lib/db.js';

const COLUMNS = ['id', 'name', 'created_at', 'expires_at', 'last_used_at'];

export const listMcpTokens = (userId) =>
  pg('mcp_tokens').where('user_id', userId).where('expires_at', '>', new Date()).select(COLUMNS).orderBy('id', 'desc');

export const countMcpTokens = async (userId) =>
  Number(
    (await pg('mcp_tokens').where('user_id', userId).where('expires_at', '>', new Date()).count('id as count').first())
      ?.count ?? 0,
  );

export const insertMcpToken = async (row) => (await pg('mcp_tokens').insert(row).returning(COLUMNS))[0];

export const deleteMcpToken = (userId, tokenId) => pg('mcp_tokens').where({ user_id: userId, id: tokenId }).delete();

export const deleteExpiredMcpTokens = (userId) =>
  pg('mcp_tokens').where('user_id', userId).where('expires_at', '<=', new Date()).delete();

export const findMcpTokenUser = (tokenHash) =>
  pg('users')
    .join('mcp_tokens', 'mcp_tokens.user_id', 'users.id')
    .where('mcp_tokens.token_hash', tokenHash)
    .where('mcp_tokens.expires_at', '>', new Date())
    .first('users.*', 'mcp_tokens.id as mcp_token_id', 'mcp_tokens.last_used_at as mcp_token_last_used_at');

export const touchMcpToken = (tokenId) => pg('mcp_tokens').where('id', tokenId).update({ last_used_at: new Date() });
