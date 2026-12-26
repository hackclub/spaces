import express from 'express';
import { z } from 'zod';
import { requireStaff } from '../admin/admin.middleware.js';
import { logAdminAction } from '../admin/admin-log.repo.js';
import { Forbidden, NotFound } from '../../lib/errors.js';
import { validate, idParam } from '../../lib/http/validate.js';
import { createMcpToken, MCP_TOKEN_DAYS } from './mcp-tokens.service.js';
import { deleteMcpToken, listMcpTokens } from './mcp-tokens.repo.js';

const router = express.Router();

router.param('tokenId', idParam('Invalid token ID'));

router.use((req, res, next) => {
  if (req.mcpUser) {
    return next(new Forbidden('MCP tokens are managed in the admin panel, not through the MCP'));
  }
  next();
});

const newToken = z.object({
  name: z.string('Give the token a name').trim().min(1, 'Give the token a name').max(100, 'Use at most 100 characters'),
  days: z.coerce
    .number()
    .refine((days) => MCP_TOKEN_DAYS.includes(days), `Choose ${MCP_TOKEN_DAYS.join(', ')} days`)
    .default(30),
});

router.get('/', requireStaff, async (req, res) => {
  res.status(200).json({ success: true, data: await listMcpTokens(req.user.id) });
});

router.post('/', requireStaff, validate({ body: newToken }), async (req, res) => {
  const created = await createMcpToken(req.user, req.body);
  await logAdminAction(req.user, 'mcp_token.create', {
    details: { id: created.id, name: created.name, expires_at: created.expires_at },
  });
  res.status(201).json({
    success: true,
    message: "Copy the token now. It won't be shown again.",
    data: created,
  });
});

router.delete('/:tokenId', requireStaff, async (req, res) => {
  const removed = await deleteMcpToken(req.user.id, req.params.tokenId);
  if (!removed) {
    throw new NotFound('Token not found');
  }
  await logAdminAction(req.user, 'mcp_token.revoke', { details: { id: req.params.tokenId } });
  res.status(200).json({ success: true, message: 'Token revoked' });
});

export default router;
