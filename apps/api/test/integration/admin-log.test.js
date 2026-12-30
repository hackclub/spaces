import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

const MIGRATION = '20261229185243_add_admin_log_space_names.js';
const DAY = 24 * 60 * 60 * 1000;

describe('the admin log after something is deleted', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let admin;
  let cookie;

  const search = async (words) =>
    (await request('GET', `/admin/logs?${new URLSearchParams({ search: words })}`, { cookie })).body.data.entries;

  const lock = (space) =>
    request('POST', `/admin/moderation/spaces/${space.id}/lock`, { cookie, body: { reason: 'Report 12' } });

  const callTool = (token, name, args) =>
    request('POST', '/mcp', {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    });

  const newToken = async () =>
    (await request('POST', '/admin/mcp-tokens', { cookie, body: { name: 'Test' } })).body.data.token;

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    admin = await api.createUser({ username: 'admin', is_superadmin: true });
    cookie = await api.signIn(admin);
  });

  after(() => stop?.());

  test('a deleted space keeps its ID, name and type, and searching for the ID finds everything about it', async () => {
    const owner = await api.createUser();
    const space = await api.createSpace(owner, { name: 'miner-9000', type: 'kicad' });
    await lock(space);
    await request('POST', `/admin/moderation/spaces/${space.id}/unlock`, { cookie, body: {} });
    assert.equal((await request('DELETE', `/admin/spaces/${space.id}`, { cookie })).status, 200);

    const entries = await search(String(space.id));
    assert.deepEqual(
      entries.map((entry) => [entry.action, entry.target_space_id, entry.target_space_name, entry.target_space_type]),
      ['space.delete', 'space.unlock', 'space.lock'].map((action) => [action, space.id, 'miner-9000', 'kicad']),
    );
  });

  test('a space that still exists shows its current name', async () => {
    const space = await api.createSpace(await api.createUser(), { name: 'first-name' });
    await lock(space);
    await api.pg('spaces').where('id', space.id).update({ name: 'second-name' });
    assert.equal((await search(String(space.id)))[0].target_space_name, 'second-name');
  });

  test('an MCP call about a space that is gone is logged too', async () => {
    const space = await api.createSpace(await api.createUser(), { name: 'gone-already' });
    await request('DELETE', `/admin/spaces/${space.id}`, { cookie });
    await callTool(await newToken(), 'get_space', { space_id: space.id });

    const [entry] = await search(String(space.id));
    assert.equal(entry.action, 'mcp.get_space');
    assert.equal(entry.target_space_id, space.id);
    assert.equal(entry.target_space_name, 'gone-already');
  });

  test("deleting an account removes its email and its spaces' names, and keeps the IDs", async () => {
    const owner = await api.createUser({ email: 'leaving@example.com' });
    const [kept, dropped] = [
      await api.createSpace(owner, { name: 'my-real-name' }),
      await api.createSpace(owner, { name: 'my-home-town', sandbox_name: 'space-second' }),
    ];
    const other = await api.createSpace(await api.createUser(), { name: 'someone-elses' });
    const token = await newToken();
    for (const space of [kept, dropped, other]) {
      await request('POST', `/admin/moderation/spaces/${space.id}/files`, { cookie, body: {} });
      await callTool(token, 'get_space', { space_id: space.id });
    }
    await request('DELETE', `/admin/spaces/${dropped.id}`, { cookie });
    assert.equal((await search(String(dropped.id))).at(-1).target_space_name, 'my-home-town');

    assert.equal((await request('DELETE', `/admin/users/${owner.id}`, { cookie })).status, 200);

    const rows = await api.pg('admin_actions').whereIn('target_space_id', [kept.id, dropped.id]);
    assert.deepEqual(
      new Set(rows.map((row) => row.action)),
      new Set(['space.browse', 'mcp.get_space', 'space.delete']),
    );
    for (const row of rows) {
      assert.equal(row.target_space_name, null, row.action);
      assert.equal(row.target_space_type, 'code-server');
      if (row.action !== 'mcp.get_space') {
        assert.equal(row.target_user_id, owner.id);
        assert.equal(row.target_email, `deleted user #${owner.id}`);
      }
    }
    assert.equal(await api.pg('admin_actions').where('target_email', owner.email).first(), undefined);
    assert.equal((await search(String(other.id)))[0].target_space_name, 'someone-elses');
  });

  test('a name whose owner the log does not say goes when the record of the deleted space does', async () => {
    const { applyRetention } = await import('../../src/modules/admin/retention.service.js');
    const space = await api.createSpace(await api.createUser(), { name: 'long-ago' });
    await lock(space);
    await callTool(await newToken(), 'get_space', { space_id: space.id });
    await request('DELETE', `/admin/spaces/${space.id}`, { cookie });
    await api
      .pg('deleted_spaces')
      .where('space_id', space.id)
      .update({ deleted_at: new Date(Date.now() - 366 * DAY) });

    await applyRetention();

    const names = Object.fromEntries(
      (await search(String(space.id))).map((entry) => [entry.action, entry.target_space_name]),
    );
    assert.deepEqual(names, { 'mcp.get_space': null, 'space.lock': 'long-ago', 'space.delete': 'long-ago' });
  });

  test('the migration fills in names, recovers IDs from the details, and can be undone', async () => {
    const {
      default: { migrations },
    } = await import('../../knexfile.js');
    const { pg } = api;
    const undo = () => pg.migrate.down({ ...migrations, name: MIGRATION });
    const redo = () => pg.migrate.up({ ...migrations, name: MIGRATION });
    await undo();

    const owner = await api.createUser();
    const alive = await api.createSpace(owner, { name: 'alive', type: 'godot' });
    const add = async (action, fields) => {
      const { details = null, ...rest } = fields;
      const [{ id }] = await pg('admin_actions')
        .insert({ actor_id: admin.id, action, details: details && JSON.stringify(details), ...rest })
        .returning('id');
      return id;
    };
    await pg('deleted_spaces').insert({ space_id: 90001, user_id: owner.id, name: 'recorded', type: 'kicad' });
    const cases = [
      [await add('space.lock', { target_space_id: alive.id }), [alive.id, 'alive', 'godot']],
      [await add('mcp.get_space', { details: { space_id: 90001 } }), [90001, 'recorded', 'kicad']],
      [await add('space.usage_check', { details: { space_id: 90002, name: 'no-owner-left' } }), [90002, null, null]],
      [await add('space.delete', { details: { name: 'old', type: 'kicad', sandbox: 'space-x' } }), [null, null, null]],
      [await add('mcp.find_spaces', { details: { search: 'robot' } }), [null, null, null]],
    ];

    await redo();
    const columns = ['target_space_id', 'target_space_name', 'target_space_type'];
    for (const [id, expected] of cases) {
      const row = await pg('admin_actions').where({ id }).first();
      assert.deepEqual(
        columns.map((column) => row[column]),
        expected,
        row.action,
      );
    }

    await undo();
    assert.equal((await pg('admin_actions').where({ id: cases[0][0] }).first()).target_space_id, alive.id);
    assert.equal((await pg('admin_actions').where({ id: cases[1][0] }).first()).target_space_id, null);
    await pg('spaces').where('id', alive.id).delete();
    assert.equal((await pg('admin_actions').where({ id: cases[0][0] }).first()).target_space_id, null);
    await redo();
  });

  test('deleting an account removes its email from roles promised before it signed up', async () => {
    const role = await api.createRole({ permissions: ['spaces.skip_verification'] });
    const promise = (email) =>
      request('PUT', '/admin/role-invites', { cookie, body: { email, roleId: role.id, granted: true } });
    assert.equal((await promise('early@example.com')).status, 200);
    assert.equal((await promise('still-waiting@example.com')).status, 200);
    const user = await api.createUser({ email: 'Early@Example.com' });
    await api.signIn(user);

    assert.equal((await request('DELETE', `/admin/users/${user.id}`, { cookie })).status, 200);

    assert.deepEqual(await search('early@example.com'), []);
    const [entry] = await api
      .pg('admin_actions')
      .where({ action: 'user.roles', target_user_id: null, target_email: `deleted user #${user.id}` });
    assert.deepEqual(entry.details, { added: [role.name], removed: [], waiting_for_login: true });
    assert.equal((await search('still-waiting@example.com')).length, 1);
  });
});
