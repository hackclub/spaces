import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

const app = express();

import api from './routes.js';
import mcp from './modules/mcp/mcp.routes.js';
import { requestId, notFound, errorHandler } from './lib/http/error-handler.js';
import { serverTiming } from './lib/http/server-timing.js';
import { apiLimiter } from './modules/auth/api-limiter.js';
import { Forbidden } from './lib/errors.js';
import { config, checkConfig } from './lib/config.js';
import { pingDatabase } from './lib/db.js';
import { logger } from './lib/logger.js';
import { getSpacesHealth } from './modules/spaces/space-tests.service.js';

for (const warning of checkConfig()) {
  logger.warn(`Config: ${warning}`);
}

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(requestId);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use((req, res, next) => {
  req.body ??= {};
  next();
});
app.use(cookieParser());
app.use(
  cors({
    origin: config.frontendUrl || 'http://localhost:5173',
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
    optionsSuccessStatus: 200,
  }),
);

app.use((req, res, next) => {
  res.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'Cross-Origin-Resource-Policy': 'same-site',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  next();
});

const frontendOrigin = new URL(config.frontendUrl || 'http://localhost:5173').origin;
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

app.use((req, res, next) => {
  const origin = req.get('origin');
  if (SAFE_METHODS.includes(req.method) || !origin) return next();

  let originHost = null;
  try {
    originHost = new URL(origin).host;
  } catch {}

  if (origin === frontendOrigin || originHost === req.get('host')) return next();

  next(new Forbidden('Requests from other websites are not allowed'));
});

app.get('/api/v1/up', (req, res) => {
  res.status(200).json({
    status: 'up',
    service: 'api',
  });
});

app.get('/api/v1/health', async (req, res) => {
  try {
    await pingDatabase(2000);
    res.status(200).json({ status: 'up', service: 'api', database: 'up' });
  } catch (error) {
    logger.error('Health check failed', { err: error });
    res.status(503).json({ status: 'down', service: 'api', database: 'down' });
  }
});

app.get('/api/v1/health/spaces', async (req, res) => {
  try {
    const { up, regions } = await getSpacesHealth();
    res.status(up ? 200 : 503).json(up ? { status: 'up' } : { status: 'down', regions });
  } catch (error) {
    logger.error('Spaces health check failed', { err: error });
    res.status(503).json({ status: 'down', regions: [] });
  }
});

app.use('/api/v1/mcp', apiLimiter, mcp);
app.use('/api/v1', serverTiming, apiLimiter, api);
app.use(notFound);
app.use(errorHandler);

export default app;
