import pg from '../../lib/db.js';

const COLUMNS = ['id', 'name', 'read_only', 'created_at', 'expires_at', 'last_used_at'];

export const listMcpTokens = (userId) =>
  pg('mcp_tokens').where('user_id', userId).where('expires_at', '>', new Date()).select(COLUMNS).orderBy('id', 'desc');

export const listOthersMcpTokens = (userId) =>
  pg('mcp_tokens')
    .join('users', 'users.id', 'mcp_tokens.user_id')
    .whereNot('mcp_tokens.user_id', userId)
    .where('mcp_tokens.expires_at', '>', new Date())
    .select(...COLUMNS.map((column) => `mcp_tokens.${column}`), 'users.username')
    .orderBy('mcp_tokens.id', 'desc');

export const countMcpTokens = async (userId) =>
  Number(
    (await pg('mcp_tokens').where('user_id', userId).where('expires_at', '>', new Date()).count('id as count').first())
      ?.count ?? 0,
  );

export const insertMcpToken = async (row) => (await pg('mcp_tokens').insert(row).returning(COLUMNS))[0];

export const findMcpToken = (tokenId) =>
  pg('mcp_tokens')
    .join('users', 'users.id', 'mcp_tokens.user_id')
    .where('mcp_tokens.id', tokenId)
    .first('mcp_tokens.id', 'mcp_tokens.name', 'mcp_tokens.user_id', 'users.email');

export const deleteMcpToken = (tokenId) => pg('mcp_tokens').where('id', tokenId).delete();

export const deleteUserMcpTokens = (userId) => pg('mcp_tokens').where('user_id', userId).delete();

export const deleteMcpTokensWithoutAccess = async (permissions) =>
  (
    await pg.raw(
      `delete from mcp_tokens using users
       where users.id = mcp_tokens.user_id
         and users.is_superadmin is not true
         and not exists (
           select 1 from user_roles join roles on roles.id = user_roles.role_id
           where user_roles.user_id = users.id and roles.permissions && ?::text[]
         )
       returning mcp_tokens.name, mcp_tokens.user_id, users.email`,
      [permissions],
    )
  ).rows;

export const deleteExpiredMcpTokens = (userId) =>
  pg('mcp_tokens').where('user_id', userId).where('expires_at', '<=', new Date()).delete();

export const findMcpTokenUser = (tokenHash) =>
  pg('users')
    .join('mcp_tokens', 'mcp_tokens.user_id', 'users.id')
    .where('mcp_tokens.token_hash', tokenHash)
    .where('mcp_tokens.expires_at', '>', new Date())
    .whereNull('users.suspended_at')
    .first(
      'users.*',
      'mcp_tokens.id as mcp_token_id',
      'mcp_tokens.read_only as mcp_token_read_only',
      'mcp_tokens.last_used_at as mcp_token_last_used_at',
    );

export const touchMcpToken = (tokenId) => pg('mcp_tokens').where('id', tokenId).update({ last_used_at: new Date() });
