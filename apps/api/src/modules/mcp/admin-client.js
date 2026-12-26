import http from 'node:http';
import express from 'express';
import { randomHex } from '../../lib/crypto.js';
import { errorHandler, notFound, requestId } from '../../lib/http/error-handler.js';

const CALL_HEADER = 'x-spaces-mcp-call';
const pendingCalls = new Map();
let internalBase = null;

const buildInternalApp = async () => {
  const { default: api } = await import('../../routes.js');
  const app = express();
  app.disable('x-powered-by');
  app.use(requestId);
  app.use((req, res, next) => {
    const callId = req.get(CALL_HEADER);
    req.mcpUser = (callId && pendingCalls.get(callId)) || null;
    if (!req.mcpUser) return res.status(401).json({ success: false, message: 'Unknown MCP call' });
    pendingCalls.delete(callId);
    req.cookies = {};
    next();
  });
  app.use(express.json());
  app.use((req, res, next) => {
    req.body ??= {};
    next();
  });
  app.use('/api/v1', api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
};

const startInternalServer = async () => {
  const app = await buildInternalApp();
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(undefined));
  });
  server.unref();
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return `http://127.0.0.1:${port}/api/v1`;
};

let starting = null;

const internalUrl = async () => {
  if (internalBase) return internalBase;
  starting ??= startInternalServer().then(
    (base) => (internalBase = base),
    (err) => {
      starting = null;
      throw err;
    },
  );
  return starting;
};

const queryString = (query) => {
  const entries = Object.entries(query ?? {}).filter(([, value]) => value !== undefined && value !== null);
  /** @type {[string, string][]} */
  const pairs = entries.map(([key, value]) => [key, String(value)]);
  return pairs.length ? `?${new URLSearchParams(pairs)}` : '';
};

/**
 * @param {any} user
 * @param {{ method?: string, path: string, query?: Record<string, unknown>, body?: unknown }} request
 */
export const callAdmin = async (user, { method = 'GET', path, query, body }) => {
  const base = await internalUrl();
  const callId = randomHex(32);
  pendingCalls.set(callId, user);

  try {
    const response = await fetch(`${base}${path}${queryString(query)}`, {
      method,
      headers: { [CALL_HEADER]: callId, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    return { status: response.status, json };
  } finally {
    pendingCalls.delete(callId);
  }
};
