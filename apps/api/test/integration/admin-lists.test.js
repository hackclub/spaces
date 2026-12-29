import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

const DAY = 24 * 60 * 60 * 1000;
const GB = 1024 ** 3;
const ago = (days) => new Date(Date.now() - days * DAY);

describe('the users and spaces lists', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let cookie;
  let withoutUsers;
  const people = {};
  const spaces = {};
  const roles = {};

  const ask = async (list, query = {}, as = cookie) => {
    const { status, body } = await request('GET', `/admin/${list}?${new URLSearchParams(query)}`, { cookie: as });
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  };
  const names = (rows) => rows.map((row) => row.name ?? row.username);
  const find = async (list, query, as) => names((await ask(list, query, as)).data);

  const pageThrough = async (list, query, limit) => {
    const rows = [];
    let cursor;
    let pages = 0;
    do {
      const page = await ask(list, { ...query, limit: String(limit), ...(cursor ? { cursor } : {}) });
      rows.push(...page.data);
      cursor = page.next_cursor;
      pages += 1;
      assert.ok(pages < 50, 'the pages never end');
    } while (cursor);
    return names(rows);
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());

    const person = async (username, fields = {}) => {
      people[username] = await api.createUser({ username, email: `${username}@mail.example`, ...fields });
    };
    await person('admin', { is_superadmin: true, hackclub_verification_status: 'pending' });
    await person('Zoe', { hackclub_id: 'ident!zoe', hackclub_verification_status: 'verified' });
    await person('adam', { beta_access: true, hackclub_verification_status: 'needs_submission' });
    await person('mia', { hackclub_verification_status: 'verified_but_over_18' });
    await person('_lee', { email: 'private.address@school.example', hackclub_verification_status: 'pending' });
    cookie = await api.signIn(people.admin);

    roles.helper = await api.createRole({ permissions: ['spaces.skip_verification'] });
    roles.viewer = await api.createRole({ permissions: ['spaces.view'] });
    await api.giveRole(people.mia, roles.helper);
    await api.giveRole(people.adam, roles.viewer);
    withoutUsers = await api.signIn(people.adam);

    const space = async (name, owner, fields = {}) => {
      spaces[name] = await api.createSpace(people[owner], { name, sandbox_name: `machine-${name}`, ...fields });
    };
    await space('arm', 'Zoe', { type: 'kicad', last_opened_at: ago(1), stored_bytes: 2 * GB });
    await space('board', 'adam', { type: 'code-server', running: true, started_at: ago(200), created_at: ago(300) });
    await space('castle', 'mia', { type: 'godot', created_at: ago(120) });
    await space('disc_half%', 'mia', { type: 'code-server', last_opened_at: ago(1), locked_at: ago(1) });
    await space('engine', '_lee', { type: 'kicad', last_opened_at: ago(95), created_at: ago(200), is_favorite: true });
    await space('unfinished', '_lee', { creating: true });
  });

  after(() => stop?.());

  test('without the new parameters both lists answer as before', async () => {
    const listed = await ask('spaces', { limit: '2' });
    assert.deepEqual(names(listed.data), ['engine', 'disc_half%']);
    assert.equal(listed.next_cursor, spaces['disc_half%'].id);
    assert.deepEqual(Object.keys(listed).sort(), ['data', 'next_cursor', 'success']);
    assert.equal('sort_key' in listed.data[0], false);
    assert.deepEqual(names((await ask('spaces', { limit: '2', cursor: 'nonsense' })).data), ['engine', 'disc_half%']);

    const users = await ask('users', { limit: '2' });
    assert.deepEqual(names(users.data), ['_lee', 'mia']);
    assert.equal(users.next_cursor, people.mia.id);
    assert.deepEqual(Object.keys(users).sort(), ['data', 'next_cursor', 'success']);

    const several = spaces.arm.id * 10 + 1;
    await api.pg('spaces').insert({ id: several, user_id: people.Zoe.id, type: 'kicad', name: 'far-away' });
    assert.deepEqual(await find('spaces', { search: String(spaces.arm.id), limit: '500' }), ['arm']);
    const shown = await find('spaces', { search: String(spaces.arm.id), match: 'shown' });
    assert.ok(shown.includes('arm') && shown.includes('far-away'));
    await api.pg('spaces').where('id', several).delete();
  });

  test('spaces by name, type, owner, email and machine', async () => {
    assert.deepEqual(await find('spaces', { search: 'CASTLE' }), ['castle']);
    assert.deepEqual(await find('spaces', { search: 'godot' }), ['castle']);
    assert.deepEqual(await find('spaces', { search: 'zoe' }), ['arm']);
    assert.deepEqual(await find('spaces', { search: 'mia@mail.example' }), ['disc_half%', 'castle']);
    assert.deepEqual(await find('spaces', { search: 'machine-board' }), ['board']);
    assert.deepEqual(await find('spaces', { search: 'half%' }), ['disc_half%']);
    assert.deepEqual(await find('spaces', { search: 'c_h' }), ['disc_half%']);
    assert.deepEqual(await find('spaces', { search: 'nothing-like-this' }), []);
  });

  test('spaces by type, status and ID', async () => {
    assert.deepEqual(await find('spaces', { type: 'kicad' }), ['engine', 'arm']);
    assert.deepEqual(await find('spaces', { type: 'blender' }), []);
    const byStatus = {
      running: ['board'],
      stopped: ['engine', 'disc_half%', 'castle', 'arm'],
      locked: ['disc_half%'],
      favorite: ['engine'],
      inactive: ['engine', 'castle'],
      never: ['castle'],
    };
    for (const [status, expected] of Object.entries(byStatus)) {
      assert.deepEqual(await find('spaces', { status }), expected, status);
    }
    assert.deepEqual(await find('spaces', { status: 'inactive', type: 'kicad', search: 'lee' }), ['engine']);
    assert.deepEqual(await find('spaces', { ids: `${spaces.arm.id},${spaces.castle.id},999999` }), ['castle', 'arm']);
  });

  test('every way to sort spaces gives the same order in one page and page by page', async () => {
    const orders = {
      newest: ['engine', 'disc_half%', 'castle', 'board', 'arm'],
      oldest: ['arm', 'board', 'castle', 'disc_half%', 'engine'],
      opened: ['disc_half%', 'arm', 'engine', 'board', 'castle'],
      owner: ['engine', 'board', 'disc_half%', 'castle', 'arm'],
      type: ['disc_half%', 'board', 'castle', 'engine', 'arm'],
    };
    for (const [sort, expected] of Object.entries(orders)) {
      assert.deepEqual(await find('spaces', { sort }), expected, sort);
      for (const size of [1, 2, 5]) assert.deepEqual(await pageThrough('spaces', { sort }, size), expected, sort);
    }
    assert.deepEqual(await pageThrough('spaces', { sort: 'owner', type: 'code-server' }, 1), ['board', 'disc_half%']);
  });

  test('every way to sort people gives the same order in one page and page by page', async () => {
    const orders = {
      newest: ['_lee', 'mia', 'adam', 'Zoe', 'admin'],
      oldest: ['admin', 'Zoe', 'adam', 'mia', '_lee'],
      active: ['mia', 'Zoe', '_lee', 'adam', 'admin'],
      spaces: ['_lee', 'mia', 'adam', 'Zoe', 'admin'],
      storage: ['Zoe', '_lee', 'mia', 'adam', 'admin'],
      username: ['_lee', 'adam', 'admin', 'mia', 'Zoe'],
    };
    for (const [sort, expected] of Object.entries(orders)) {
      assert.deepEqual(await find('users', { sort }), expected, sort);
      for (const size of [1, 2, 5]) assert.deepEqual(await pageThrough('users', { sort }, size), expected, sort);
    }
    assert.deepEqual(await pageThrough('users', { sort: 'spaces', spaces_from: '1' }, 1), [
      '_lee',
      'mia',
      'adam',
      'Zoe',
    ]);
  });

  test('a page is not repeated or skipped when a space of the page before is deleted', async () => {
    const extra = await api.createSpace(people.admin, { name: 'temporary', sandbox_name: 'machine-temporary' });
    const first = await ask('spaces', { sort: 'owner', limit: '3' });
    assert.deepEqual(names(first.data), ['engine', 'board', 'temporary']);
    await api.pg('spaces').where('id', extra.id).delete();
    const next = await ask('spaces', { sort: 'owner', limit: '3', cursor: first.next_cursor });
    assert.deepEqual(names(next.data), ['disc_half%', 'castle', 'arm']);
  });

  test('the filters of the Users tab', async () => {
    assert.deepEqual(await find('users', { superadmin_or_role: 'true' }), ['mia', 'adam', 'admin']);
    assert.deepEqual(await find('users', { beta_tester: 'true' }), ['adam', 'admin']);
    assert.deepEqual(await find('users', { verified: 'true' }), ['mia', 'Zoe']);
    assert.deepEqual(await find('users', { role_id: String(roles.helper.id) }), ['mia']);
    assert.deepEqual(await find('users', { spaces_to: '0' }), ['admin']);
    assert.deepEqual(await find('users', { search: 'private.address' }), ['_lee']);
    const id = String(people.mia.id);
    assert.deepEqual(await find('users', { search: id }), ['mia']);
    assert.ok((await find('users', { search: id, match: 'shown' })).includes('mia'));
  });

  test('the summary counts what matches and everything there is, whatever the page', async () => {
    const page = await ask('spaces', { summary: 'true', limit: '1', search: 'mia' });
    assert.deepEqual(page.summary, { matching: 2, total: 5, types: ['code-server', 'godot', 'kicad'] });

    const users = await ask('users', { summary: 'true', limit: '1', spaces_from: '1' });
    assert.equal(users.data.length, 1);
    assert.deepEqual(users.summary, {
      matching: 4,
      total: 5,
      roles: [roles.helper, roles.viewer].map(({ id, name }) => ({ id, name })),
    });
  });

  test('staff who only see part of an email cannot find out the rest by searching', async () => {
    const visible = await ask('spaces', { search: 'engine' }, withoutUsers);
    assert.equal(visible.data[0].email, 'p***@school.example');

    for (const match of [{}, { match: 'shown' }]) {
      for (const search of ['private.address@school.example', 'private', 'pr', 'address', 'rivate.address@school']) {
        const page = await ask('spaces', { search, summary: 'true', ...match }, withoutUsers);
        assert.deepEqual([page.data, page.summary.matching], [[], 0], search);
      }
    }
    assert.deepEqual(await find('spaces', { search: 'p***@school', match: 'shown' }, withoutUsers), ['engine']);
    assert.deepEqual(await find('spaces', { search: 'school.example', match: 'shown' }, withoutUsers), ['engine']);
    assert.deepEqual(await find('spaces', { search: 'school.example' }, withoutUsers), []);
    assert.deepEqual(await find('spaces', { search: 'private.address', match: 'shown' }), ['engine']);

    const cursor = (await ask('spaces', { sort: 'owner', limit: '1' }, withoutUsers)).next_cursor;
    assert.doesNotMatch(Buffer.from(cursor, 'base64url').toString(), /@/);
  });

  test('a wrong sort, status, ID list or page is refused instead of ignored', async () => {
    const { next_cursor: cursor } = await ask('spaces', { sort: 'opened', limit: '1' });
    const wrong = [
      'spaces?sort=email',
      'spaces?status=broken',
      'spaces?ids=1,two',
      'spaces?summary=maybe',
      'spaces?sort=opened&cursor=12',
      'spaces?sort=owner&cursor=bm90LWpzb24',
      `users?sort=storage&cursor=${Buffer.from('["x",1]').toString('base64url')}`,
      `spaces?sort=opened&cursor=${cursor}x`,
      'users?sort=email',
      'users?role_id=helper',
    ];
    for (const path of wrong) {
      assert.equal((await request('GET', `/admin/${path}`, { cookie })).status, 400, path);
    }
  });
});
