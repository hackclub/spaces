import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('limits on guessing codes', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;

  const statuses = async (count, send) => {
    const found = [];
    for (let i = 0; i < count; i++) found.push((await send(i)).status);
    return found;
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  beforeEach(() => api.pg('rate_limits').delete());

  test('someone signed in gets 5 tries at an event code, whatever else they send', async () => {
    const cookie = await api.signIn(await api.createUser());
    const tried = await statuses(6, (i) =>
      request('POST', '/users/me/event', { cookie, body: { code: `GUESS${i}`, email: `${i}@example.com` } }),
    );
    assert.deepEqual(tried, [403, 403, 403, 403, 403, 429]);
  });

  test('wrong event codes also count for the whole network', async () => {
    const cookies = [];
    for (let i = 0; i < 5; i++) cookies.push(await api.signIn(await api.createUser()));
    const tried = await statuses(21, (i) =>
      request('POST', '/users/me/event', { cookie: cookies[i % 5], body: { code: `GUESS${i}` } }),
    );
    assert.equal(tried.at(-1), 429);
  });

  test('signing in counts tries per account named, not per extra email sent along', async () => {
    await api.createUser({ email: 'target@example.com', username: 'target' });
    const tried = await statuses(6, (i) =>
      request('POST', '/users/login', {
        body: { identifier: i % 2 ? 'Target' : ' target ', verificationCode: '123456', email: `${i}@example.com` },
      }),
    );
    assert.equal(tried.at(-1), 429);
    assert.ok(!tried.slice(0, 5).includes(429));
  });

  test('a request that makes no sense is refused without using up tries', async () => {
    const tried = await statuses(8, () =>
      request('POST', '/users/login', { body: { identifier: 'target', verificationCode: 'nope' } }),
    );
    assert.deepEqual(new Set(tried), new Set([400]));
  });
});
