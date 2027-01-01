import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { spec } from '../support/contract.js';
import { needsDatabase, sandboxCalls } from '../support/environment.js';
import { listRoutes, toOpenApiPath } from '../support/routes.js';

const STAFF = 'any admin permission';
const GRANTS = 'role grants';
const SUPERADMIN = 'superadmin';

/** @type {[string, string, string | string[]][]} */
const ROUTES = [
  ['GET', '/admin/analytics', 'stats.view'],
  ['POST', '/admin/analytics', 'stats.view'],
  ['GET', '/admin/stats', 'stats.view'],
  ['POST', '/admin/stats', 'stats.view'],
  ['GET', '/admin/usage', 'usage.view'],
  ['POST', '/admin/usage', 'usage.view'],
  ['GET', '/admin/measurements', 'usage.view'],
  ['GET', '/admin/unusual-runs', 'usage.view'],
  ['POST', '/admin/unusual-runs/check', 'usage.view'],
  ['GET', '/admin/sandbox-stats', 'sandbox.view'],
  ['POST', '/admin/sandbox-stats', 'sandbox.view'],
  ['GET', '/admin/hackatime', 'hackatime.view'],
  ['POST', '/admin/hackatime', 'hackatime.view'],
  ['POST', '/admin/hackatime/recalculate', SUPERADMIN],
  ['GET', '/admin/logs', 'logs.view'],
  ['POST', '/admin/logs', 'logs.view'],
  ['GET', '/admin/sign-in-emails', STAFF],
  ['GET', '/admin/search', STAFF],

  ['GET', '/admin/users', 'users.view'],
  ['POST', '/admin/users', 'users.view'],
  ['PATCH', '/admin/users/:userId', 'users.limits'],
  ['POST', '/admin/users/:userId/update', 'users.limits'],
  ['DELETE', '/admin/users/:userId', 'users.delete'],
  ['POST', '/admin/users/:userId/delete', 'users.delete'],
  ['POST', '/admin/users/:userId/beta', 'beta.manage'],
  ['POST', '/admin/users/:userId/sign-out', 'users.sign_out'],
  ['POST', '/admin/users/:userId/stop-spaces', 'users.stop_spaces'],
  ['POST', '/admin/users/:userId/suspend', 'users.suspend'],
  ['POST', '/admin/users/:userId/unsuspend', 'users.suspend'],
  ['GET', '/admin/users/:userId/timeline', 'users.view'],
  ['GET', '/admin/users/:userId/notes', 'users.view'],
  ['POST', '/admin/users/:userId/notes', 'users.view'],
  ['DELETE', '/admin/users/:userId/notes/:noteId', 'users.view'],
  ['POST', '/admin/users/:userId/grant-role', GRANTS],
  ['PUT', '/admin/users/:userId/roles', SUPERADMIN],
  ['POST', '/admin/users/:userId/roles', SUPERADMIN],
  ['POST', '/admin/users/:userId/superadmin', SUPERADMIN],
  ['GET', '/admin/blocked-sign-ins', 'users.suspend'],
  ['DELETE', '/admin/blocked-sign-ins/:blockId', 'users.suspend'],

  ['GET', '/admin/role-invites', GRANTS],
  ['POST', '/admin/role-invites', GRANTS],
  ['PUT', '/admin/role-invites', GRANTS],
  ['POST', '/admin/role-invites/set', GRANTS],
  ['GET', '/admin/roles', SUPERADMIN],
  ['POST', '/admin/roles', SUPERADMIN],
  ['POST', '/admin/roles/create', SUPERADMIN],
  ['PATCH', '/admin/roles/:roleId', SUPERADMIN],
  ['POST', '/admin/roles/:roleId/update', SUPERADMIN],
  ['DELETE', '/admin/roles/:roleId', SUPERADMIN],
  ['POST', '/admin/roles/:roleId/delete', SUPERADMIN],
  ['GET', '/admin/roles/:roleId/members', SUPERADMIN],
  ['POST', '/admin/roles/:roleId/members', SUPERADMIN],
  ['POST', '/admin/roles/:roleId/members/add', SUPERADMIN],
  ['POST', '/admin/roles/:roleId/members/remove', SUPERADMIN],
  ['DELETE', '/admin/roles/:roleId/members/:userId', SUPERADMIN],

  ['GET', '/admin/spaces', 'spaces.view'],
  ['POST', '/admin/spaces', 'spaces.view'],
  ['GET', '/admin/space-addresses', 'spaces.view'],
  ['DELETE', '/admin/spaces/:spaceId', 'spaces.delete'],
  ['POST', '/admin/spaces/:spaceId/delete', 'spaces.delete'],
  ['GET', '/admin/moderation/spaces/:spaceId', 'spaces.view'],
  ['POST', '/admin/moderation/spaces/:spaceId/stop', 'users.stop_spaces'],
  ['POST', '/admin/moderation/spaces/:spaceId/lock', 'moderation.lock'],
  ['POST', '/admin/moderation/spaces/:spaceId/unlock', 'moderation.lock'],
  ['POST', '/admin/moderation/spaces/:spaceId/files', 'moderation.files'],
  ['POST', '/admin/moderation/spaces/:spaceId/file', 'moderation.files'],
  ['POST', '/admin/moderation/spaces/:spaceId/full-access', 'moderation.full_access'],
  ['POST', '/admin/moderation/spaces/:spaceId/release', 'moderation.full_access'],
  ['POST', '/admin/moderation/spaces/:spaceId/hackatime-stats', SUPERADMIN],
  ['POST', '/admin/my-spaces/:spaceId/run', STAFF],

  ['GET', '/admin/templates', 'templates.manage'],
  ['POST', '/admin/templates', 'templates.manage'],
  ['POST', '/admin/templates/rebuild', 'templates.manage'],
  ['GET', '/admin/space-types', 'templates.manage'],
  ['POST', '/admin/space-types', 'templates.manage'],
  ['POST', '/admin/space-types/:type/beta', ['templates.manage', 'beta.manage']],
  ['POST', '/admin/space-types/:type/prebuilt-image', 'templates.manage'],
  ['GET', '/admin/desktop-images', 'templates.manage'],
  ['POST', '/admin/desktop-images', 'templates.manage'],
  ['POST', '/admin/desktop-images/for-everyone', 'templates.manage'],
  ['GET', '/admin/orphan-snapshots', SUPERADMIN],
  ['POST', '/admin/orphan-snapshots/delete', SUPERADMIN],

  ['GET', '/admin/events', 'events.manage'],
  ['POST', '/admin/events', 'events.manage'],
  ['PATCH', '/admin/events/:eventId', 'events.manage'],
  ['DELETE', '/admin/events/:eventId', 'events.manage'],
  ['GET', '/admin/events/:eventId/attendees', 'events.manage'],
  ['DELETE', '/admin/events/:eventId/attendees/:userId', 'events.manage'],
  ['POST', '/admin/events/:eventId/attendees/:userId/restore', 'events.manage'],

  ['GET', '/admin/mcp-tokens', STAFF],
  ['POST', '/admin/mcp-tokens', STAFF],
  ['GET', '/admin/mcp-tokens/others', SUPERADMIN],
  ['DELETE', '/admin/mcp-tokens/:tokenId', STAFF],
];

const NOBODY = 999999;
const MISSING = {
  ':userId': NOBODY,
  ':spaceId': NOBODY,
  ':roleId': NOBODY,
  ':blockId': NOBODY,
  ':noteId': NOBODY,
  ':tokenId': NOBODY,
  ':eventId': 'recMissing',
  ':type': 'no-such-type',
};

const NEEDED_QUERY = { '/admin/space-addresses': '?url=nobody.vercel.run', '/admin/search': '?q=nobody' };

const pathFor = (path, ids = {}) => path.replace(/:\w+/g, (name) => String(ids[name] ?? MISSING[name]));
const routesNeeding = (wanted) => ROUTES.filter(([, , needs]) => needs === wanted);
const permissionsOf = (needs) => ([STAFF, GRANTS, SUPERADMIN].includes(needs) ? null : [needs].flat());

describe('admin and moderation access', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let served;
  let permissionKeys;
  let owner;
  let space;
  let perk;
  const cookies = {};

  const withRole = async (fields) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole(fields));
    return { user, cookie: await api.signIn(user) };
  };
  const withPermissions = async (permissions) => (await withRole({ permissions })).cookie;
  const allExcept = (...left) => [...permissionKeys].filter((key) => !left.includes(key));

  before(async () => {
    api = await import('../support/api.js');
    served = await listRoutes();
    await api.resetDatabase();
    const started = await api.startApi();
    stop = started.stop;
    let calls = 0;
    request = (method, path, options) => {
      calls += 1;
      const address = `10.0.${calls >> 8}.${calls & 255}`;
      return started.request(method, path, { ...options, headers: { 'x-forwarded-for': address } });
    };
    ({ PERMISSION_KEYS: permissionKeys } = await import('../../src/modules/roles/permissions.service.js'));

    owner = await api.createUser();
    space = await api.createSpace(owner);
    perk = await api.createRole({ permissions: ['spaces.skip_verification'] });
    cookies.plain = await api.signIn(await api.createUser());
    cookies.perk = await withPermissions(['spaces.skip_verification']);
    cookies.everyPermission = await withPermissions([...permissionKeys]);
    cookies.everything = (await withRole({ permissions: [...permissionKeys], grants: [perk.id] })).cookie;
    cookies.superadmin = await api.signIn(await api.createUser({ is_superadmin: true }));
  });

  after(() => stop?.());

  test('every admin route the API serves is in the table above, and the table lists nothing else', () => {
    const prefix = '/api/v1';
    const inApp = new Set(
      served
        .filter(({ path }) => path.startsWith(`${prefix}/admin`))
        .map(({ method, path }) => `${method.toUpperCase()} ${path.slice(prefix.length)}`),
    );
    const inTable = new Set(ROUTES.map(([method, path]) => `${method} ${path}`));

    assert.ok(inApp.size > 0);
    assert.deepEqual(
      [...inApp].filter((route) => !inTable.has(route)),
      [],
      'served, but not in the table',
    );
    assert.deepEqual(
      [...inTable].filter((route) => !inApp.has(route)),
      [],
      'in the table, but not served',
    );
    assert.equal(inTable.size, ROUTES.length, 'listed twice');
  });

  test('the API reference names the same permission for every admin route', () => {
    for (const [method, path, needs] of ROUTES) {
      const operation = spec.paths[toOpenApiPath(path)][method.toLowerCase()];
      assert.deepEqual(operation['x-permission'], needs, `${method} ${path}`);
    }
    const inTable = new Set(ROUTES.map(([method, path]) => `${method} ${toOpenApiPath(path)}`));
    const elsewhere = Object.entries(spec.paths).flatMap(([path, operations]) =>
      Object.entries(operations)
        .filter(([, operation]) => operation['x-permission'])
        .map(([method]) => `${method.toUpperCase()} ${path}`)
        .filter((route) => !inTable.has(route)),
    );
    assert.deepEqual(elsewhere, [], 'needs a permission, but not in the table');
  });

  test('every admin route needs a session', async () => {
    for (const [method, path] of ROUTES) {
      const response = await request(method, pathFor(path), { body: {} });
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  });

  test('every admin route refuses people without a role, and people whose role is only a perk', async () => {
    for (const [method, path] of ROUTES) {
      for (const cookie of [cookies.plain, cookies.perk]) {
        const response = await request(method, pathFor(path), { cookie, body: {} });
        assert.equal(response.status, 403, `${method} ${path}`);
      }
    }
  });

  test('each route refuses a role that has every permission except one it needs', async () => {
    for (const permission of permissionKeys) {
      const cookie = await withPermissions(allExcept(permission));
      for (const [method, path, needs] of ROUTES.filter(([, , wanted]) =>
        permissionsOf(wanted)?.includes(permission),
      )) {
        const response = await request(method, pathFor(path), { cookie, body: {} });
        assert.equal(response.status, 403, `${method} ${path} needs ${needs}, without ${permission}`);
      }
    }
  });

  test('each route lets in someone with only what it needs', async () => {
    const entry = {
      [STAFF]: await withPermissions(['stats.view']),
      [GRANTS]: (await withRole({ grants: [perk.id] })).cookie,
      [SUPERADMIN]: cookies.superadmin,
    };
    for (const [method, path, needs] of ROUTES) {
      const cookie = entry[String(needs)] ?? (await withPermissions(permissionsOf(needs)));
      const ids = method === 'GET' ? { ':userId': owner.id, ':spaceId': space.id, ':roleId': perk.id } : {};
      const response = await request(method, pathFor(path, ids) + (NEEDED_QUERY[path] ?? ''), {
        cookie,
        body: { type: 'no-such-type' },
      });
      assert.ok(![401, 403].includes(response.status), `${method} ${path} with ${needs}: ${response.status}`);
      if (method === 'GET' && !path.includes(':eventId')) assert.equal(response.status, 200, `${method} ${path}`);
      assert.notEqual(response.status, 500, `${method} ${path}`);
    }
  });

  test('superadmin routes refuse a role with every permission and a role it can give', async () => {
    for (const [method, path] of routesNeeding(SUPERADMIN)) {
      const response = await request(method, pathFor(path), { cookie: cookies.everything, body: {} });
      assert.equal(response.status, 403, `${method} ${path}`);
    }
  });

  test('routes for giving roles refuse a role with every permission that gives no roles', async () => {
    for (const [method, path] of routesNeeding(GRANTS)) {
      const response = await request(method, pathFor(path), { cookie: cookies.everyPermission, body: {} });
      assert.equal(response.status, 403, `${method} ${path}`);
    }
  });

  test('no role can change people with a staff role, or superadmins, or their spaces', async () => {
    const body = {
      reason: 'Report 14',
      max_spaces: 20,
      beta_access: true,
      roleId: perk.id,
      granted: true,
      text: 'Asked about limits',
    };
    const protectedPeople = {
      'someone with a staff role': (await withRole({ permissions: ['stats.view'] })).user,
      'someone who can give roles': (await withRole({ grants: [perk.id] })).user,
      'a superadmin': await api.createUser({ is_superadmin: true }),
    };
    const targeted = ROUTES.filter(
      ([, path, needs]) =>
        /^\/admin\/(users\/:userId|(moderation\/)?spaces\/:spaceId)/.test(path) && needs !== SUPERADMIN,
    );
    assert.ok(targeted.length > 0);

    for (const [who, person] of Object.entries(protectedPeople)) {
      const theirs = await api.createSpace(person);
      for (const [method, path] of targeted) {
        const response = await request(method, pathFor(path, { ':userId': person.id, ':spaceId': theirs.id }), {
          cookie: cookies.everything,
          body,
        });
        assert.equal(response.status, 403, `${method} ${path} for ${who}`);
        assert.equal(response.body.message, 'Only superadmins can manage people with roles');
      }
      const after = await api.pg('users').where('id', person.id).first();
      assert.equal(after.max_spaces, person.max_spaces);
      assert.ok(await api.pg('spaces').where('id', theirs.id).first());
    }
  });

  test('a role can change people whose only role is a perk', async () => {
    const { user } = await withRole({ permissions: ['spaces.skip_verification'] });
    const response = await request('PATCH', `/admin/users/${user.id}`, {
      cookie: cookies.everything,
      body: { max_spaces: 20 },
    });
    assert.equal(response.status, 200);
  });

  test('someone who can give a role can give and take away only that one', async () => {
    const [given, other, turnedStaff] = [
      await api.createRole({ permissions: ['spaces.skip_verification'] }),
      await api.createRole({ permissions: ['spaces.skip_verification'] }),
      await api.createRole({ permissions: ['users.view'] }),
    ];
    const { user: giver, cookie } = await withRole({ grants: [given.id, turnedStaff.id] });
    const person = await api.createUser();
    const { user: colleague } = await withRole({ permissions: ['stats.view'] });
    const rolesOf = (user) => api.pg('user_roles').where('user_id', user.id).pluck('role_id');

    const byId = (user, role, granted) =>
      request('POST', `/admin/users/${user.id}/grant-role`, { cookie, body: { roleId: role.id, granted } });
    const byEmail = (user, role, granted) =>
      request('PUT', '/admin/role-invites', { cookie, body: { email: user.email, roleId: role.id, granted } });

    const listed = await request('GET', '/admin/role-invites', { cookie });
    assert.deepEqual(
      listed.body.data.roles.map((role) => role.id),
      [given.id],
    );

    for (const change of [byId, byEmail]) {
      assert.equal((await change(person, given, true)).status, 200);
      assert.deepEqual(await rolesOf(person), [given.id]);
      assert.equal((await change(person, given, false)).status, 200);
      assert.deepEqual(await rolesOf(person), []);

      for (const role of [other, turnedStaff]) {
        const refused = await change(person, role, true);
        assert.equal(refused.status, 403);
        assert.equal(refused.body.message, "You can't give or remove that role");
      }
      assert.deepEqual(await rolesOf(person), []);

      const before = await rolesOf(giver);
      const own = await change(giver, given, true);
      assert.equal(own.status, 403);
      assert.deepEqual(await rolesOf(giver), before);

      assert.equal((await change(colleague, given, true)).status, 403);
      assert.equal((await rolesOf(colleague)).includes(given.id), false);
    }
  });

  test('a superadmin cannot remove their own superadmin, and another superadmin can', async () => {
    const first = await api.createUser({ is_superadmin: true });
    const second = await api.createUser({ is_superadmin: true });
    const remove = async (actor) =>
      request('POST', `/admin/users/${first.id}/superadmin`, {
        cookie: await api.signIn(actor),
        body: { is_superadmin: false },
      });
    const isSuperadmin = async () => (await api.pg('users').where('id', first.id).first()).is_superadmin;

    const own = await remove(first);
    assert.equal(own.status, 400);
    assert.equal(own.body.message, "You can't change your own superadmin");
    assert.equal(await isSuperadmin(), true);

    assert.equal((await remove(second)).status, 200);
    assert.equal(await isSuperadmin(), false);
  });

  test('lists only show whole emails to staff who can see the users list', async () => {
    const person = await api.createUser({ username: 'hidden', email: 'hidden.person@example.com' });
    const theirs = await api.createSpace(person);
    await api.pg('space_runs').insert({
      space_id: theirs.id,
      user_id: person.id,
      type: theirs.type,
      hostname: 'hidden.vercel.run',
      started_at: new Date(Date.now() - 6 * 60 * 60 * 1000),
      stopped_at: new Date(),
      cpu_ms: 5 * 60 * 60 * 1000,
    });
    await request('POST', `/admin/moderation/spaces/${theirs.id}/lock`, {
      cookie: cookies.superadmin,
      body: { reason: 'Report 15' },
    });
    const everyoneElse = await withPermissions(allExcept('users.view'));
    const lists = [
      '/admin/usage',
      '/admin/unusual-runs',
      '/admin/spaces',
      '/admin/space-addresses?url=hidden.vercel.run',
      '/admin/logs',
    ];

    for (const path of lists) {
      const masked = JSON.stringify((await request('GET', path, { cookie: everyoneElse })).body);
      assert.match(masked, /h\*\*\*@example\.com/, path);
      assert.doesNotMatch(masked, /hidden\.person/, path);
      const whole = JSON.stringify((await request('GET', path, { cookie: cookies.everything })).body);
      assert.match(whole, /hidden\.person@example\.com/, path);
    }

    const found = await request('GET', '/admin/spaces?search=hidden.person', { cookie: everyoneElse });
    assert.deepEqual(found.body.data, []);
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
