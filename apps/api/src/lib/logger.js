import { AsyncLocalStorage } from 'async_hooks';
import { config } from './config.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /authorization|cookie|token|password|secret|api_?key|email/i;
const MAX_STRING = 2000;

const requestContext = new AsyncLocalStorage();

export const runWithRequestId = (requestId, task) => requestContext.run({ requestId }, task);

const clip = (text) => (text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}…` : text);

const serializeError = (value) => {
  if (!(value instanceof Error)) return typeof value === 'string' ? clip(value) : value;
  /** @type {Error & { code?: unknown, status?: number, statusCode?: number }} */
  const err = value;
  return {
    name: err.name,
    message: clip(String(err.message)),
    ...(err.code !== undefined ? { code: err.code } : {}),
    ...(err.status !== undefined || err.statusCode !== undefined ? { status: err.status ?? err.statusCode } : {}),
    ...(err.stack ? { stack: clip(err.stack) } : {}),
    ...(err.cause !== undefined ? { cause: serializeError(err.cause) } : {}),
  };
};

const clean = (value, depth = 0) => {
  if (value instanceof Error) return serializeError(value);
  if (typeof value === 'string') return clip(value);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (depth > 3) return '[object]';
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => clean(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, SECRET_KEY.test(key) ? '[redacted]' : clean(item, depth + 1)]),
  );
};

const threshold = () => LEVELS[config.logLevel] ?? LEVELS.info;

const readable = (entry) => {
  const { time, level, msg, err, ...fields } = entry;
  const extra = Object.entries(fields).map(
    ([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`,
  );
  const lines = [
    `${time.slice(11, 19)} ${level.toUpperCase().padEnd(5)} ${msg}${extra.length ? ` ${extra.join(' ')}` : ''}`,
  ];
  if (err) lines.push(typeof err === 'object' ? err.stack || `${err.name}: ${err.message}` : String(err));
  return lines.join('\n');
};

const write = (level, bindings, msg, fields = {}) => {
  if (LEVELS[level] < threshold()) return;
  const entry = {
    time: new Date().toISOString(),
    level,
    msg,
    ...(requestContext.getStore()?.requestId ? { requestId: requestContext.getStore().requestId } : {}),
    ...clean({ ...bindings, ...fields }),
  };
  const line = config.isProduction ? JSON.stringify(entry) : readable(entry);
  (LEVELS[level] >= LEVELS.warn ? process.stderr : process.stdout).write(`${line}\n`);
};

const createLogger = (bindings = {}) => ({
  debug: (msg, fields) => write('debug', bindings, msg, fields),
  info: (msg, fields) => write('info', bindings, msg, fields),
  warn: (msg, fields) => write('warn', bindings, msg, fields),
  error: (msg, fields) => write('error', bindings, msg, fields),
  child: (more) => createLogger({ ...bindings, ...more }),
});

export const logger = createLogger();
