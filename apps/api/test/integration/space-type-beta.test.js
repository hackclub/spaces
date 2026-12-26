import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('making a space type beta or launching it', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let player;
  let manager;

  const withPermissions = async (permissions) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions }));
    return api.signIn(user);
  };

  const visibleTypes = async () =>
    (await request('GET', '/spaces/types', { cookie: player })).body.data.types.map((type) => type.value);

  const setBeta = (type, beta, cookie = manager) =>
    request('POST', `/admin/space-types/${type}/beta`, { cookie, body: { beta } });

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    player = await api.signIn(await api.createUser());
    manager = await withPermissions(['templates.manage', 'beta.manage', 'logs.view']);
  });

  after(() => stop?.());

  test('it needs both the space types permission and the beta permission', async () => {
    assert.equal((await setBeta('renpy', false, '')).status, 401);
    assert.equal((await setBeta('renpy', false, player)).status, 403);
    assert.equal((await setBeta('renpy', false, await withPermissions(['templates.manage']))).status, 403);
    assert.equal((await setBeta('renpy', false, await withPermissions(['beta.manage']))).status, 403);
  });

  test('launching a beta type shows it to everyone, and making it beta again hides it', async () => {
    assert.ok(!(await visibleTypes()).includes('renpy'));

    const launched = await setBeta('renpy', false);
    assert.equal(launched.status, 200);
    assert.equal(launched.body.data.find((type) => type.type === 'renpy').beta, false);
    assert.ok((await visibleTypes()).includes('renpy'));
    assert.deepEqual(await api.pg('space_type_settings').where('type', 'renpy').pluck('beta'), [false]);

    assert.equal((await setBeta('renpy', true)).status, 200);
    assert.ok(!(await visibleTypes()).includes('renpy'));
    assert.equal(await api.pg('space_type_settings').where('type', 'renpy').first(), undefined);
  });

  test('a launched type made beta again refuses new spaces from people without beta access', async () => {
    assert.equal((await setBeta('blender', true)).status, 200);
    assert.ok(!(await visibleTypes()).includes('blender'));

    const refused = await request('POST', '/spaces', { cookie: player, body: { type: 'blender', name: 'Blender' } });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.message, 'Invalid space type');
    assert.ok(!refused.body.validTypes.includes('blender'));

    assert.equal((await setBeta('blender', false)).status, 200);
    assert.ok((await visibleTypes()).includes('blender'));
  });

  test('creating a space refuses types that are missing, made up or not text', async () => {
    const create = (body) => request('POST', '/spaces', { cookie: player, body });

    for (const type of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'nope', 42, ['kicad'], {}]) {
      const refused = await create({ type, name: 'Mine' });
      assert.equal(refused.status, 400, JSON.stringify(type));
      assert.equal(refused.body.message, 'Invalid space type');
    }
    for (const body of [{}, { type: '' }, { type: null }]) {
      const refused = await create(body);
      assert.equal(refused.status, 400);
      assert.equal(refused.body.message, 'Missing space type');
    }
    assert.equal((await create({ type: 'code-server', name: { first: 'Mine' } })).status, 400);
  });

  test('each change is logged once, and setting the same value again changes nothing', async () => {
    await api.pg('admin_actions').delete();
    assert.equal((await setBeta('linux-desktop', false)).status, 200);
    assert.equal((await setBeta('linux-desktop', false)).status, 200);

    const actions = await api.pg('admin_actions').where('action', 'space_type.beta');
    assert.equal(actions.length, 1);
    const details = typeof actions[0].details === 'string' ? JSON.parse(actions[0].details) : actions[0].details;
    assert.deepEqual(details, { type: 'linux-desktop', title: details.title, from: true, to: false });
    assert.equal((await setBeta('linux-desktop', true)).status, 200);
  });

  test('an unknown type is a 404 and a missing flag is refused', async () => {
    assert.equal((await setBeta('nope', true)).status, 404);
    assert.equal((await setBeta('constructor', true)).status, 404);
    assert.equal((await request('POST', '/admin/space-types/renpy/beta', { cookie: manager, body: {} })).status, 400);
  });
});
