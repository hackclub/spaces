import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase, sandboxCalls } from '../support/environment.js';

const READS = [
  ['GET', '/admin/analytics', 'stats.view'],
  ['GET', '/admin/stats', 'stats.view'],
  ['GET', '/admin/usage', 'usage.view'],
  ['GET', '/admin/measurements', 'usage.view'],
  ['GET', '/admin/unusual-runs', 'usage.view'],
  ['GET', '/admin/users', 'users.view'],
  ['GET', '/admin/spaces', 'spaces.view'],
  ['GET', '/admin/blocked-sign-ins', 'users.suspend'],
  ['GET', '/admin/logs', 'logs.view'],
  ['GET', '/admin/templates', 'templates.manage'],
  ['GET', '/admin/space-types', 'templates.manage'],
  ['GET', '/admin/moderation/spaces/:space', 'spaces.view'],
];

const CHANGES = [
  ['GET', '/admin/sandbox-stats', 'sandbox.view'],
  ['GET', '/admin/hackatime', 'hackatime.view'],
  ['POST', '/admin/unusual-runs/check', 'usage.view'],
  ['POST', '/admin/templates/rebuild', 'templates.manage'],
  ['PATCH', '/admin/users/:user', 'users.limits'],
  ['POST', '/admin/users/:user/beta', 'beta.manage'],
  ['POST', '/admin/users/:user/sign-out', 'users.sign_out'],
  ['POST', '/admin/users/:user/stop-spaces', 'users.stop_spaces'],
  ['POST', '/admin/users/:user/suspend', 'users.suspend'],
  ['POST', '/admin/users/:user/unsuspend', 'users.suspend'],
  ['DELETE', '/admin/blocked-sign-ins/1', 'users.suspend'],
  ['DELETE', '/admin/users/:user', 'users.delete'],
  ['DELETE', '/admin/spaces/:space', 'spaces.delete'],
  ['POST', '/admin/moderation/spaces/:space/lock', 'moderation.lock'],
  ['POST', '/admin/moderation/spaces/:space/unlock', 'moderation.lock'],
  ['POST', '/admin/moderation/spaces/:space/files', 'moderation.files'],
  ['POST', '/admin/moderation/spaces/:space/file', 'moderation.files'],
  ['POST', '/admin/moderation/spaces/:space/full-access', 'moderation.full_access'],
  ['POST', '/admin/moderation/spaces/:space/release', 'moderation.full_access'],
  ['POST', '/admin/moderation/spaces/:space/stop', 'users.stop_spaces'],
];

const SUPERADMIN_ONLY = [
  ['GET', '/admin/roles'],
  ['POST', '/admin/roles/create'],
  ['POST', '/admin/users/:user/superadmin'],
  ['PUT', '/admin/users/:user/roles'],
  ['POST', '/admin/hackatime/recalculate'],
  ['GET', '/admin/orphan-snapshots'],
  ['POST', '/admin/orphan-snapshots/delete'],
  ['POST', '/admin/moderation/spaces/:space/hackatime-stats'],
];

const EVERY_ROUTE = [...READS, ...CHANGES, ...SUPERADMIN_ONLY];

describe('admin and moderation access', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let permissionKeys;
  let owner;
  let space;
  const cookies = {};

  const pathFor = (path) => path.replace(':user', String(owner.id)).replace(':space', String(space.id));

  const withPermissions = async (permissions) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions }));
    return api.signIn(user);
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    ({ PERMISSION_KEYS: permissionKeys } = await import('../../src/modules/roles/permissions.service.js'));

    owner = await api.createUser();
    space = await api.createSpace(owner);
    cookies.plain = await api.signIn(await api.createUser());
    cookies.everything = await withPermissions([...permissionKeys]);
    cookies.superadmin = await api.signIn(await api.createUser({ is_superadmin: true }));
  });

  after(() => stop?.());

  test('every admin route needs a session', async () => {
    for (const [method, path] of EVERY_ROUTE) {
      const response = await request(method, pathFor(path), { body: {} });
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  });

  test('every admin route refuses people without a role', async () => {
    for (const [method, path] of EVERY_ROUTE) {
      const response = await request(method, pathFor(path), { cookie: cookies.plain, body: {} });
      assert.equal(response.status, 403, `${method} ${path}`);
    }
  });

  test('each route refuses a role that has every permission except the one it needs', async () => {
    for (const [method, path, permission] of [...READS, ...CHANGES]) {
      const cookie = await withPermissions([...permissionKeys].filter((key) => key !== permission));
      const response = await request(method, pathFor(path), { cookie, body: {} });
      assert.equal(response.status, 403, `${method} ${path} without ${permission}`);
    }
  });

  test('each read route answers a role with only the permission it needs', async () => {
    for (const [method, path, permission] of READS) {
      const response = await request(method, pathFor(path), { cookie: await withPermissions([permission]) });
      assert.equal(response.status, 200, `${method} ${path} with ${permission}`);
      assert.equal(response.body.success, true);
    }
  });

  test('superadmin routes refuse a role with every permission and answer a superadmin', async () => {
    for (const [method, path] of SUPERADMIN_ONLY) {
      const response = await request(method, pathFor(path), { cookie: cookies.everything, body: {} });
      assert.equal(response.status, 403, `${method} ${path}`);
    }
    assert.equal((await request('GET', '/admin/roles', { cookie: cookies.superadmin })).status, 200);
  });

  test('a superadmin viewing as a role gets only the permissions of that role', async () => {
    const role = await api.createRole({ permissions: ['spaces.view'] });
    const cookie = `${cookies.superadmin}; view_as=${role.id}`;

    const me = await request('GET', '/users/me', { cookie });
    assert.equal(me.body.data.is_superadmin, false);
    assert.deepEqual(me.body.data.permissions, ['spaces.view']);
    assert.equal((await request('GET', '/admin/spaces', { cookie })).status, 200);
    assert.equal((await request('GET', '/admin/users', { cookie })).status, 403);
    assert.equal((await request('GET', '/admin/roles', { cookie })).status, 403);
  });

  test('a moderator can lock and unlock a space, and both actions are logged', async () => {
    const cookie = await withPermissions(['moderation.lock', 'logs.view']);
    const path = `/admin/moderation/spaces/${space.id}`;

    assert.equal((await request('POST', `${path}/lock`, { cookie, body: {} })).status, 400);
    assert.equal((await request('POST', `${path}/lock`, { cookie, body: { reason: 'Report 12' } })).status, 200);
    assert.ok(sandboxCalls.some((call) => call.name === 'Sandbox.get'));
    assert.equal((await api.pg('spaces').where('id', space.id).first()).locked_reason, 'Report 12');
    assert.equal((await request('POST', `${path}/lock`, { cookie, body: { reason: 'Again' } })).status, 400);

    assert.equal((await request('POST', `${path}/unlock`, { cookie, body: {} })).status, 200);
    assert.equal((await api.pg('spaces').where('id', space.id).first()).locked_at, null);

    const actions = await api.pg('admin_actions').where('target_space_id', space.id).orderBy('id').pluck('action');
    assert.deepEqual(actions, ['space.lock', 'space.unlock']);
  });

  test('only superadmins can moderate the spaces of people with roles', async () => {
    const staff = await api.createUser();
    await api.giveRole(staff, await api.createRole({ permissions: ['users.view'] }));
    const staffSpace = await api.createSpace(staff);
    const path = `/admin/moderation/spaces/${staffSpace.id}/lock`;

    const moderator = await withPermissions(['moderation.lock']);
    assert.equal((await request('POST', path, { cookie: moderator, body: { reason: 'Report 13' } })).status, 403);
    assert.equal(
      (await request('POST', path, { cookie: cookies.superadmin, body: { reason: 'Report 13' } })).status,
      200,
    );
  });

  test('a missing space is a 404 for someone allowed to moderate', async () => {
    const cookie = await withPermissions(['moderation.lock']);
    const response = await request('POST', '/admin/moderation/spaces/999999/lock', { cookie, body: { reason: 'x' } });
    assert.equal(response.status, 404);
  });
});
