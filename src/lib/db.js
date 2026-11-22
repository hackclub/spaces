import knex from 'knex';
import { config } from './config.js';

const pg = knex({
  client: 'pg',
  connection: config.pgConnectionString,
  searchPath: ['knex', 'public'],
});

console.log("Connected to PostgreSQL database");

export default pg;
