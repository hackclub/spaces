import app from './app.js';
import pg from './lib/db.js';
import { config } from './lib/config.js';
import { startAutoStopJob } from './modules/spaces/auto-stop.service.js';
import { logger } from './lib/logger.js';

const port = config.port;

async function main() {
  await pg.raw('select 1');
  logger.info('Connected to PostgreSQL');

  app.listen(port, () => {
    logger.info(`Server is up at http://localhost:${port}`);
    startAutoStopJob();
  });
}

main();
