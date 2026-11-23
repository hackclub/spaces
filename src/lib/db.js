import knex from 'knex';
import { config } from './config.js';

const pg = knex({
  client: 'pg',
  connection: config.pgConnectionString,
  searchPath: ['knex', 'public'],
});

export default pg;
