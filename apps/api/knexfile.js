import path from 'path';
import { config } from './src/lib/config.js';

export default {
  client: 'pg',
  connection: config.pgConnectionString,
  searchPath: ['knex', 'public'],
  migrations: {
    directory: path.join(import.meta.dirname, 'db', 'migrations'),
  },
  seeds: {
    directory: path.join(import.meta.dirname, 'db', 'seeds'),
  },
};
