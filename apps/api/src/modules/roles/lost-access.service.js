import { logAdminAction } from '../admin/admin-log.repo.js';
import { deleteMcpTokensWithoutAccess } from '../mcp/mcp-tokens.repo.js';
import { STAFF_PERMISSION_KEYS } from './permissions.service.js';
import { cancelLostInvites } from './role-invites.service.js';

const revokeLostMcpTokens = async (actor) => {
  const revoked = await deleteMcpTokensWithoutAccess(STAFF_PERMISSION_KEYS);
  for (const [id, tokens] of Map.groupBy(revoked, (token) => token.user_id)) {
    await logAdminAction(actor, 'mcp_token.revoke', {
      targetUser: { id, email: tokens[0].email },
      details: { names: tokens.map((token) => token.name) },
      reason: 'They no longer have a role that can use the admin MCP',
    });
  }
};

export const dropLostAccess = async (actor) => {
  await cancelLostInvites(actor);
  await revokeLostMcpTokens(actor);
};
