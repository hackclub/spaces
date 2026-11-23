import { config } from '../../src/lib/config.js';
import { createTokenCrypto } from '../../src/lib/crypto.js';

const keys = createTokenCrypto(() => config.hackatime.tokenKey);

const rewrite = async (knex, rows, transform) => {
  for (const row of rows) {
    const value = transform(row.hackatime_api_key);
    if (value) await knex('users').where('id', row.id).update({ hackatime_api_key: value });
  }
};

export async function up(knex) {
  if (!keys.configured()) return;
  const rows = await knex('users')
    .whereNotNull('hackatime_api_key')
    .whereNot('hackatime_api_key', 'like', 'v1.%')
    .select('id', 'hackatime_api_key');
  await rewrite(knex, rows, keys.encrypt);
}

export async function down(knex) {
  if (!keys.configured()) return;
  const rows = await knex('users')
    .where('hackatime_api_key', 'like', 'v1.%')
    .select('id', 'hackatime_api_key');
  await rewrite(knex, rows, keys.decrypt);
}
