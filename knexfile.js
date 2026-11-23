import { config } from './src/lib/config.js';

export default {
  client: 'pg',
  connection: config.pgConnectionString,
  searchPath: ['knex', 'public'],
  migrations: {
    directory: './migrations',
  },
  seeds: {
    directory: './seeds',
  },
};
