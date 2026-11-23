import knex from 'knex';
import { config } from './config.js';

const pg = knex({
  client: 'pg',
  connection: config.pgConnectionString,
  searchPath: ['knex', 'public'],
});

export const pingDatabase = (timeoutMs) => {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Database did not answer within ${timeoutMs} ms`)), timeoutMs);
  });
  return Promise.race([pg.raw('select 1'), timeout]).finally(() => clearTimeout(timer));
};

export default pg;
