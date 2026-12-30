import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('what the list says about a space that is changing', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let user;
  let cookie;
  let space;

  const MINUTE = 60 * 1000;

  const listedAfter = async (fields) => {
    await api
      .pg('spaces')
      .where('id', space.id)
      .update({ running: false, reserved_at: null, transition: null, locked_at: null, ...fields });
    const { body } = await request('GET', '/spaces', { cookie });
    return body.data.spaces[0];
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    user = await api.createUser();
    cookie = await api.signIn(user);
    space = await api.createSpace(user);
  });

  after(() => stop?.());

  test('a space that is starting, stopping or being deleted says so', async () => {
    const now = new Date();
    assert.equal((await listedAfter({})).status, 'stopped');
    assert.equal((await listedAfter({ running: true })).status, 'running');
    assert.equal((await listedAfter({ reserved_at: now, transition: 'starting' })).status, 'starting');
    assert.equal((await listedAfter({ reserved_at: now })).status, 'starting');
    const stopping = await listedAfter({ running: true, reserved_at: now, transition: 'stopping' });
    assert.deepEqual([stopping.status, stopping.running], ['stopping', true]);
    assert.equal((await listedAfter({ reserved_at: now, transition: 'deleting' })).status, 'deleting');
  });

  test('a start that was cut off long ago does not count', async () => {
    const longAgo = new Date(Date.now() - 16 * MINUTE);
    assert.equal((await listedAfter({ reserved_at: longAgo, transition: 'starting' })).status, 'stopped');
  });

  test('a locked space stays locked, and how it changes is not sent as extra fields', async () => {
    const listed = await listedAfter({ reserved_at: new Date(), transition: 'starting', locked_at: new Date() });
    assert.equal(listed.status, 'locked');
    for (const field of ['reserved_at', 'transition']) assert.ok(!(field in listed));
  });
});
