import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mcpTokenUser } from './mcp-tokens.service.js';
import { buildMcpServer } from './mcp.server.js';

const router = express.Router();

router.post('/', async (req, res) => {
  const { user, readOnly } = await mcpTokenUser(req.get('authorization'));
  const server = buildMcpServer(user, { readOnly });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

const notAllowed = (req, res) => {
  res.set('Allow', 'POST');
  res.status(405).json({ success: false, message: 'This MCP endpoint only takes POST requests' });
};

router.get('/', notAllowed);
router.delete('/', notAllowed);

export default router;
