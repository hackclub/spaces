import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('rate limit store', { skip: needsDatabase }, () => {
  let api;
  let store;

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    const { postgresStore } = await import('../../src/lib/http/rate-limit-store.js');
    store = postgresStore('test:');
    store.init({ windowMs: 60 * 1000 });
  });

  after(() => api?.pg.destroy());

  test('hits add up per key within the window', async () => {
    assert.equal(await store.get('a'), undefined);
    assert.equal((await store.increment('a')).totalHits, 1);
    assert.equal((await store.increment('a')).totalHits, 2);
    assert.equal((await store.increment('b')).totalHits, 1);

    await store.decrement('a');
    assert.equal((await store.get('a')).totalHits, 1);

    await store.resetKey('a');
    assert.equal(await store.get('a'), undefined);
    assert.equal((await store.get('b')).totalHits, 1);
  });

  test('a key starts again from one once its window has passed', async () => {
    await store.increment('c');
    await store.increment('c');
    await api
      .pg('rate_limits')
      .where('key', 'test:c')
      .update({ reset_at: new Date(Date.now() - 1000) });

    assert.equal(await store.get('c'), undefined);
    assert.equal((await store.increment('c')).totalHits, 1);
  });

  test('hits that arrive at the same time are all counted', async () => {
    await Promise.all(Array.from({ length: 20 }, () => store.increment('d')));
    assert.equal((await store.get('d')).totalHits, 20);
  });
});
