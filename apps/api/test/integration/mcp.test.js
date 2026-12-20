import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('the admin MCP', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let owner;
  let space;
  let messageId = 0;

  const mintToken = async (cookie, body = { name: 'Laptop', days: 7 }) =>
    request('POST', '/admin/mcp-tokens', { cookie, body });

  const staffWith = async (permissions) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions }));
    return { user, cookie: await api.signIn(user) };
  };

  const rpc = (token, method, params = {}) => {
    messageId += 1;
    return request('POST', '/mcp', {
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        accept: 'application/json, text/event-stream',
      },
      body: { jsonrpc: '2.0', id: messageId, method, params },
    });
  };

  const callTool = async (token, name, args = {}) => {
    const response = await rpc(token, 'tools/call', { name, arguments: args });
    assert.equal(response.status, 200);
    const { result } = response.body;
    return { isError: Boolean(result.isError), data: JSON.parse(result.content[0].text) };
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    owner = await api.createUser({ username: 'robotmaker' });
    space = await api.createSpace(owner, { name: 'robot-arm', drive_name: null });
  });

  after(() => stop?.());

  test('only people with an admin role can mint tokens, and the token is shown once', async () => {
    const plain = await api.signIn(await api.createUser());
    assert.equal((await mintToken(plain)).status, 403);
    assert.equal((await request('POST', '/admin/mcp-tokens', { body: { name: 'x' } })).status, 401);

    const { user, cookie } = await staffWith(['spaces.view']);
    const created = await mintToken(cookie);
    assert.equal(created.status, 201);
    assert.match(created.body.data.token, /^spaces_mcp_[0-9a-f]{64}$/);

    const listed = await request('GET', '/admin/mcp-tokens', { cookie });
    assert.equal(listed.body.data.length, 1);
    assert.equal(listed.body.data[0].token, undefined);

    const stored = await api.pg('mcp_tokens').where('user_id', user.id).first();
    assert.notEqual(stored.token_hash, created.body.data.token);
    assert.equal(
      (await api.pg('admin_actions').where('actor_id', user.id).pluck('action')).includes('mcp_token.create'),
      true,
    );
  });

  test('the MCP refuses missing, wrong and revoked tokens', async () => {
    assert.equal((await rpc(null, 'tools/list')).status, 401);
    assert.equal((await rpc(`spaces_mcp_${'0'.repeat(64)}`, 'tools/list')).status, 401);

    const { cookie } = await staffWith(['spaces.view']);
    const { data } = (await mintToken(cookie)).body;
    assert.equal((await rpc(data.token, 'tools/list')).status, 200);
    assert.equal((await request('DELETE', `/admin/mcp-tokens/${data.id}`, { cookie })).status, 200);
    assert.equal((await rpc(data.token, 'tools/list')).status, 401);
  });

  test('a token lists the tools and answers with its owner permissions', async () => {
    const { cookie } = await staffWith(['spaces.view']);
    const { token } = (await mintToken(cookie)).body.data;

    const init = await rpc(token, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    assert.equal(init.body.result.serverInfo.name, 'spaces-admin');

    const names = (await rpc(token, 'tools/list')).body.result.tools.map((tool) => tool.name);
    for (const name of ['get_space', 'list_space_files', 'open_full_access', 'stop_space', 'set_prebuilt_image']) {
      assert.ok(names.includes(name), name);
    }

    const details = await callTool(token, 'get_space', { space_id: space.id });
    assert.equal(details.isError, false);
    assert.equal(details.data.data.engine, 'classic');
    assert.equal(details.data.data.owner.username, 'robotmaker');

    const refused = await callTool(token, 'stop_space', { space_id: space.id, reason: 'Testing' });
    assert.equal(refused.isError, true);
    assert.equal(refused.data.status, 403);
  });

  test('answers never carry emails and every call is in the admin log', async () => {
    const { user, cookie } = await staffWith(['spaces.view', 'users.view', 'users.stop_spaces']);
    const { token } = (await mintToken(cookie)).body.data;

    const spaces = await callTool(token, 'find_spaces', { search: 'robot' });
    assert.equal(spaces.isError, false);
    assert.ok(spaces.data.data.length >= 1);
    assert.doesNotMatch(JSON.stringify(spaces.data), /@example\.com|"email"/);

    const users = await callTool(token, 'find_users', { search: 'robotmaker' });
    assert.doesNotMatch(JSON.stringify(users.data), /@example\.com|"email"/);

    const stopped = await callTool(token, 'stop_space', { space_id: space.id, reason: 'Testing' });
    assert.equal(stopped.isError, false);

    const actions = await api.pg('admin_actions').where('actor_id', user.id).orderBy('id').select('action', 'reason');
    assert.deepEqual(
      actions.map(({ action }) => action),
      ['mcp_token.create', 'mcp.find_spaces', 'mcp.find_users', 'mcp.stop_space'],
    );
    assert.equal(actions.at(-1).reason, 'Testing');
  });

  test('MCP tokens cannot be used as a session for the rest of the API', async () => {
    const { cookie } = await staffWith(['spaces.view']);
    const { token } = (await mintToken(cookie)).body.data;
    assert.equal((await request('GET', '/admin/spaces', { headers: { authorization: token } })).status, 401);
    assert.equal(
      (await request('GET', '/admin/mcp-tokens', { headers: { authorization: `Bearer ${token}` } })).status,
      401,
    );
  });
});
