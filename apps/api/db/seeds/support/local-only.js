import { config } from '../../../src/lib/config.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

const databaseHost = (knex) =>
  String(knex.client.connectionSettings?.host ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, '$1');

export const assertLocalDatabase = (knex) => {
  if (config.isProduction) {
    throw new Error('Seeds never run with NODE_ENV=production.');
  }
  const host = databaseHost(knex);
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Seeds only run against a database on this computer (localhost, 127.0.0.1 or ::1), not "${host || 'no host'}".`,
    );
  }
};
