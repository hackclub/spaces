import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

const NEXT_DEPLOY_DIR = path.join(import.meta.dirname, '..', '..', 'db', 'migrations', 'next-deploy');
const nothingWaiting =
  !fs.existsSync(NEXT_DEPLOY_DIR) || !fs.readdirSync(NEXT_DEPLOY_DIR).some((file) => file.endsWith('.js'));

describe('migrations', { skip: needsDatabase }, () => {
  let pg;
  let migrations;

  const tables = async () =>
    (await pg('pg_tables').where('schemaname', 'public').pluck('tablename')).filter(
      (name) => !name.startsWith('knex_migrations'),
    );

  before(async () => {
    let resetDatabase;
    ({ pg, resetDatabase } = await import('../support/api.js'));
    ({
      default: { migrations },
    } = await import('../../knexfile.js'));
    await resetDatabase();
  });

  after(() => pg.destroy());

  test('every migration runs down and up again on an empty database', async () => {
    const [done, pending] = await pg.migrate.list(migrations);
    assert.equal(pending.length, 0);
    assert.ok(done.length > 0);
    assert.ok((await tables()).includes('users'));

    await pg.migrate.rollback(migrations, true);
    assert.deepEqual(await tables(), []);

    await pg.migrate.latest(migrations);
    assert.equal((await pg.migrate.list(migrations))[1].length, 0);
  });

  test('the migrations waiting in next-deploy run up and down on top of them', { skip: nothingWaiting }, async () => {
    const withNextDeploy = {
      ...migrations,
      directory: [migrations.directory, path.join(migrations.directory, 'next-deploy')],
    };
    const [, waiting] = await pg.migrate.list(withNextDeploy);
    assert.ok(waiting.length > 0);

    await pg.migrate.latest(withNextDeploy);
    await pg.migrate.rollback(withNextDeploy);
    assert.equal((await pg.migrate.list(withNextDeploy))[1].length, waiting.length);
  });
});
