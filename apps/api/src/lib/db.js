import knex from 'knex';
import { config } from './config.js';
import { logger } from './logger.js';

const knexLog = (level) => (message) =>
  logger[level]('Database client', { detail: message instanceof Error ? message.message : String(message) });

const pg = knex({
  client: 'pg',
  connection: {
    connectionString: config.pgConnectionString,
    statement_timeout: config.pgStatementTimeoutMs,
  },
  pool: { min: 0, max: config.pgPoolMax, idleTimeoutMillis: 10000 },
  acquireConnectionTimeout: 10000,
  searchPath: ['knex', 'public'],
  log: {
    warn: knexLog('warn'),
    error: knexLog('error'),
    deprecate: knexLog('warn'),
    debug: knexLog('debug'),
  },
});

export const pingDatabase = (timeoutMs) => {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Database did not answer within ${timeoutMs} ms`)), timeoutMs);
  });
  return Promise.race([pg.raw('select 1'), timeout]).finally(() => clearTimeout(timer));
};

export default pg;
