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

  test("wrong codes from one network don't lock the account's owner out on another", async () => {
    await api.createUser({ email: 'victim@example.com', username: 'victim' });
    const from = (network) => () =>
      request('POST', '/users/login', {
        headers: { 'x-forwarded-for': network },
        body: { identifier: 'victim@example.com', verificationCode: '123456' },
      });
    assert.equal((await statuses(6, from('203.0.113.7'))).at(-1), 429);
    assert.notEqual((await from('198.51.100.9')()).status, 429);
  });

  test('staff are told once an hour when sign-in emails are nearly used up', async () => {
    const staff = await api.createUser();
    await api.giveRole(staff, await api.createRole({ permissions: ['stats.view'] }));
    const cookie = await api.signIn(staff);
    const use = async () => (await request('GET', '/admin/sign-in-emails', { cookie })).body.data;
    const logged = () => api.pg('admin_actions').where('action', 'sign_in_emails.nearly_used');
    const send = (i) => request('POST', '/users/send', { body: { identifier: `busy${i}@example.com` } });

    assert.deepEqual(await use(), { used: 0, limit: 300, resets_at: null, nearly_used: false });
    await api
      .pg('rate_limits')
      .insert({ key: 'send-code-global:global', hits: 238, reset_at: new Date(Date.now() + 30 * 60 * 1000) });
    await send(1);
    assert.equal((await use()).nearly_used, false);
    assert.equal((await logged()).length, 0);
    await send(2);
    await send(3);
    const now = await use();
    assert.deepEqual([now.used, now.nearly_used], [241, true]);
    const entries = await logged();
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0].details, { used: 240, limit: 300 });

    const plain = await api.signIn(await api.createUser());
    assert.equal((await request('GET', '/admin/sign-in-emails', { cookie: plain })).status, 403);
  });

  describe('during an event', () => {
    let event;
    const sendFrom = (network) => (i) =>
      request('POST', '/users/send', {
        headers: { 'x-forwarded-for': network },
        body: { identifier: `person${i}-${network}@example.com`, event: event.code },
      });

    before(async () => {
      const cookie = await api.signIn(await api.createUser({ is_superadmin: true }));
      const body = { name: 'Workshop', status: 'Active', maxPeople: 10 };
      event = (await request('POST', '/admin/events', { cookie, body })).body.data;
    });

    test("one network can't use up what the whole event may send", async () => {
      const loop = await statuses(27, sendFrom('203.0.113.7'));
      assert.equal(loop.filter((status) => status === 200).length, 25);
      assert.equal((await sendFrom('198.51.100.9')(0)).status, 200);
    });

    test('events leave some sign-in emails for everyone else', async () => {
      const resetAt = new Date(Date.now() + 60 * 60 * 1000);
      await api.pg('rate_limits').insert([
        { key: 'send-code-global:global', hits: 240, reset_at: resetAt },
        { key: 'send-code-events:global', hits: 240, reset_at: resetAt },
      ]);
      assert.equal((await sendFrom('203.0.113.7')(50)).status, 429);
      const outside = await request('POST', '/users/send', { body: { identifier: 'someone-else@example.com' } });
      assert.equal(outside.status, 200);
    });
  });

  test('a request that makes no sense is refused without using up tries', async () => {
    const tried = await statuses(8, () =>
      request('POST', '/users/login', { body: { identifier: 'target', verificationCode: 'nope' } }),
    );
    assert.deepEqual(new Set(tried), new Set([400]));
  });
});
