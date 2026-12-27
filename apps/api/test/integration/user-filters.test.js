import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

const GB = 1024 ** 3;
const DAY = 24 * 60 * 60 * 1000;

describe('finding people by their limits and use', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let cookie;
  let token;

  const find = async (query) => {
    const { status, body } = await request('GET', `/admin/users?${new URLSearchParams(query)}`, { cookie });
    assert.equal(status, 200);
    return body.data.map((user) => user.username).sort();
  };

  const callFindUsers = async (args) => {
    const { body } = await request('POST', '/mcp', {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'find_users', arguments: args } },
    });
    const [{ text }] = body.result.content;
    return { isError: Boolean(body.result.isError), text };
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());

    const admin = await api.createUser({ username: 'admin', is_superadmin: true, hackclub_id: 'ident!admin' });
    cookie = await api.signIn(admin);
    token = (await request('POST', '/admin/mcp-tokens', { cookie, body: { name: 'Test' } })).body.data.token;

    await api.createUser({ username: 'plain', hackclub_verification_status: 'pending' });
    await api.createUser({ username: 'blocked', max_spaces: 0 });
    await api.createUser({ username: 'four', max_spaces: 4 });
    await api.createUser({ username: 'two-at-once', max_running: 2 });
    await api.createUser({ username: 'suspended', suspended_at: new Date() });

    const helper = await api.createUser({ username: 'helper', beta_access: true });
    const role = await api.createRole({ permissions: ['spaces.view'] });
    await api.pg('roles').where('id', role.id).update({ name: 'Helpers' });
    await api.giveRole(helper, role);

    const busy = await api.createUser({ username: 'busy', max_storage_gb: 100 });
    await api.createSpace(busy, {
      sandbox_name: 'busy-1',
      stored_bytes: 20 * GB,
      running: true,
      last_opened_at: new Date(),
    });
    await api.createSpace(busy, { sandbox_name: 'busy-2', stored_bytes: 15 * GB });
    const away = await api.createUser({ username: 'away' });
    await api.createSpace(away, { sandbox_name: 'away-1', last_opened_at: new Date(Date.now() - 100 * DAY) });
  });

  after(() => stop?.());

  test('by limits', async () => {
    assert.deepEqual(await find({ max_spaces_to: 9 }), ['blocked', 'four']);
    assert.deepEqual(await find({ max_spaces_from: 1, max_spaces_to: 9 }), ['four']);
    assert.deepEqual(await find({ max_running_from: 2 }), ['two-at-once']);
    assert.deepEqual(await find({ max_storage_gb_from: 31 }), ['busy']);
  });

  test('custom limits are the ones that differ from what a new person gets', async () => {
    assert.deepEqual(await find({ custom_limits: true }), ['blocked', 'busy', 'four', 'two-at-once']);
    assert.deepEqual(await find({ custom_limits: false }), ['admin', 'away', 'helper', 'plain', 'suspended']);
  });

  test('by what they use', async () => {
    assert.deepEqual(await find({ spaces_from: 2 }), ['busy']);
    assert.deepEqual(await find({ spaces_from: 1, spaces_to: 1 }), ['away']);
    assert.deepEqual(await find({ storage_gb_from: 34.5 }), ['busy']);
    assert.deepEqual(await find({ running: true }), ['busy']);
    assert.ok((await find({ running: false })).includes('plain'));
    assert.deepEqual(await find({ active_within_days: 7 }), ['busy']);
    assert.deepEqual(await find({ inactive_for_days: 90 }), ['away']);
  });

  test('by who they are', async () => {
    assert.deepEqual(await find({ suspended: true }), ['suspended']);
    assert.deepEqual(await find({ beta_access: true }), ['helper']);
    assert.deepEqual(await find({ superadmin: true }), ['admin']);
    assert.deepEqual(await find({ has_role: true }), ['helper']);
    assert.deepEqual(await find({ role: 'helpers' }), ['helper']);
    assert.deepEqual(await find({ hackclub_linked: true }), ['admin']);
    assert.deepEqual(await find({ verification: 'pending' }), ['plain']);
    assert.deepEqual(await find({ in_club: true }), []);
    assert.deepEqual(await find({ club_leader: true }), []);
  });

  test('a filter with a wrong value is refused instead of ignored', async () => {
    for (const query of ['max_spaces_to=few', 'suspended=maybe', 'inactive_for_days=0', 'role=']) {
      assert.equal((await request('GET', `/admin/users?${query}`, { cookie })).status, 400, query);
    }
  });

  test('the MCP tool takes the same filters, page by page', async () => {
    const first = await callFindUsers({ max_spaces_to: 9, limit: 1 });
    assert.equal(first.isError, false);
    assert.match(first.text, /"username": "four"/);
    assert.doesNotMatch(first.text, /"username": "blocked"/);
    const cursor = Number(first.text.match(/"next_cursor": (\d+)/)[1]);

    const second = await callFindUsers({ max_spaces_to: 9, limit: 1, cursor });
    assert.match(second.text, /"username": "blocked"/);

    const third = await callFindUsers({ custom_limits: false, suspended: true });
    assert.match(third.text, /"username": "suspended"/);
    assert.match(third.text, /"next_cursor": null/);
  });
});
