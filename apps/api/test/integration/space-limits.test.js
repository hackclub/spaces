import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('space limits', { skip: needsDatabase }, () => {
  let api;
  let lifecycle;
  let request;
  let stop;

  const giveSpaces = async (user, count, fields = {}) => {
    for (let number = 1; number <= count; number++) {
      await api.createSpace(user, { sandbox_name: `space-limits-${user.id}-${number}`, ...fields });
    }
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  test('a new person can have 10 spaces', async () => {
    const user = await api.createUser();
    await giveSpaces(user, 4);

    const { status, body } = await request('GET', '/users/limits', { cookie: await api.signIn(user) });

    assert.equal(status, 200);
    assert.equal(body.data.spaces, 4);
    assert.equal(body.data.max_spaces, 10);
  });

  test('creating stops at the limit', async () => {
    const user = await api.createUser();
    await giveSpaces(user, 10);

    await assert.rejects(lifecycle.createSpace(user, 'code-server', 'one-more'), {
      status: 403,
      code: 'space_limit',
      message: 'You already have 10 spaces, the most you can have. Delete one to make a new one.',
    });
  });

  test('a limit of 0 says creating is off', async () => {
    const user = await api.createUser({ max_spaces: 0 });

    await assert.rejects(lifecycle.createSpace(user, 'code-server', 'first'), {
      status: 403,
      message: "You can't create spaces right now.",
    });
  });

  test('the migration raises the old limit of 3 and keeps every other number', async () => {
    const migration = await import('../../db/migrations/20261226_raise_space_limit.js');
    const old = await api.createUser({ max_spaces: 3 });
    const paused = await api.createUser({ max_spaces: 0 });
    const custom = await api.createUser({ max_spaces: 5 });

    await migration.up(api.pg);

    const limitOf = async ({ id }) => (await api.pg('users').where({ id }).first('max_spaces')).max_spaces;
    assert.equal(await limitOf(old), 10);
    assert.equal(await limitOf(paused), 0);
    assert.equal(await limitOf(custom), 5);
  });

  test('the later migration raises every limit under 10 and keeps higher ones', async () => {
    const migration = await import('../../db/migrations/20261227000005_raise_custom_space_limits.js');
    const before = [0, 2, 4, 9, 10, 25];
    const users = [];
    for (const max_spaces of before) users.push(await api.createUser({ max_spaces }));

    await migration.up(api.pg);

    const after = [];
    for (const { id } of users) after.push((await api.pg('users').where({ id }).first('max_spaces')).max_spaces);
    assert.deepEqual(after, [10, 10, 10, 10, 10, 25]);
  });
});
