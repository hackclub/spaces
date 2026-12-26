import { hashToken, randomHex } from '../../lib/crypto.js';
import { BadRequest, Unauthorized } from '../../lib/errors.js';
import {
  countMcpTokens,
  deleteExpiredMcpTokens,
  findMcpTokenUser,
  insertMcpToken,
  touchMcpToken,
} from './mcp-tokens.repo.js';

export const MCP_TOKEN_PREFIX = 'spaces_mcp_';
export const MCP_TOKEN_DAYS = [7, 30, 90];
export const MAX_MCP_TOKENS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const TOUCH_EVERY_MS = 5 * 60 * 1000;

export const createMcpToken = async (user, { name, days, read_only: readOnly }) => {
  await deleteExpiredMcpTokens(user.id);
  if ((await countMcpTokens(user.id)) >= MAX_MCP_TOKENS) {
    throw new BadRequest(`You can have up to ${MAX_MCP_TOKENS} MCP tokens. Revoke one first.`);
  }

  const token = `${MCP_TOKEN_PREFIX}${randomHex(32)}`;
  const row = await insertMcpToken({
    user_id: user.id,
    name,
    read_only: readOnly,
    token_hash: hashToken(token),
    expires_at: new Date(Date.now() + days * DAY_MS),
  });
  return { ...row, token };
};

export const readMcpToken = (header) => {
  const value = typeof header === 'string' ? header.trim() : '';
  const token = value.toLowerCase().startsWith('bearer ') ? value.slice(7).trim() : value;
  return token.startsWith(MCP_TOKEN_PREFIX) ? token : null;
};

export const mcpTokenUser = async (header) => {
  const token = readMcpToken(header);
  if (!token) {
    throw new Unauthorized('Send a Spaces MCP token as "Authorization: Bearer spaces_mcp_..."');
  }

  const found = await findMcpTokenUser(hashToken(token));
  if (!found) {
    throw new Unauthorized('This MCP token is not valid. It may have expired or been revoked.');
  }

  const { mcp_token_id: tokenId, mcp_token_read_only: readOnly, mcp_token_last_used_at: lastUsed, ...user } = found;
  if (!lastUsed || Date.now() - new Date(lastUsed).getTime() > TOUCH_EVERY_MS) {
    await touchMcpToken(tokenId);
  }
  return { user, tokenId, readOnly };
};
