import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe("a person's timeline", { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let admin;
  let cookie;

  const ask = async (person, query = {}, as = cookie) =>
    request('GET', `/admin/users/${person.id}/timeline?${new URLSearchParams(query)}`, { cookie: as });
  const timeline = async (person, query, as) => {
    const { status, body } = await ask(person, query, as);
    assert.equal(status, 200, JSON.stringify(body));
    return body.data;
  };
  const everyPage = async (person, query) => {
    const pages = [];
    let cursor;
    do {
      const { status, body } = await ask(person, { ...query, ...(cursor ? { cursor } : {}) });
      assert.equal(status, 200, JSON.stringify(body));
      pages.push(body.data);
      cursor = body.next_cursor;
    } while (cursor);
    return pages;
  };
  const kinds = (entries) => entries.map(({ kind }) => kind);

  const personAt = (created, fields = {}) => api.createUser({ created_at: created, ...fields });
  const run = (space, started, fields = {}) =>
    api.pg('space_runs').insert({
      space_id: space.id,
      user_id: space.user_id,
      type: space.type,
      started_at: started,
      ...fields,
    });
  const action = (fields) =>
    api.pg('admin_actions').insert({ actor_id: admin.id, actor_email: admin.email, ...fields });
  const coded = (fields) =>
    api.pg('hackatime_activity').insert({ source: 'spaces', hackatime_user_id: '5', machine: 'laptop', ...fields });
  const signInWith = async (...permissions) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions }));
    return api.signIn(user);
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    admin = await api.createUser({ username: 'ada', is_superadmin: true });
    cookie = await api.signIn(admin);
  });

  after(() => stop?.());

  test('one list has everything, newest first, with one line per run', async () => {
    const fern = await personAt('2026-10-01T08:00:00Z');
    const arm = await api.createSpace(fern, { name: 'robot-arm', created_at: '2026-10-01T09:00:00Z' });
    await api.pg('deleted_spaces').insert({
      space_id: 70001,
      user_id: fern.id,
      name: 'miner',
      type: 'godot',
      created_at: '2026-10-02T09:00:00Z',
      deleted_at: '2026-10-03T12:00:00Z',
    });
    await api.pg('logins').insert({ user_id: fern.id, method: 'hackclub', created_at: '2026-10-01T08:00:00Z' });
    await run(arm, '2026-10-01T10:00:00Z', { stopped_at: '2026-10-01T11:30:00Z', stop_reason: 'idle' });
    await run({ id: 70001, user_id: fern.id, type: 'godot' }, '2026-10-02T10:00:00Z', {
      stopped_at: '2026-10-02T10:20:00Z',
      stop_reason: 'locked',
    });
    await run(arm, '2026-10-04T10:00:00Z');
    await action({
      action: 'space.lock',
      target_space_id: 70001,
      target_space_name: 'miner',
      details: JSON.stringify({ was_running: true }),
      reason: 'Mining',
      created_at: '2026-10-02T10:20:00Z',
    });
    await action({ action: 'user.limits', target_user_id: fern.id, created_at: '2026-10-03T13:00:00Z' });
    await coded({ user_id: fern.id, space_id: arm.id, hour: '2026-10-01T10:00:00Z', seconds: 1800 });
    await coded({ user_id: fern.id, space_id: arm.id, hour: '2026-10-01T11:00:00Z', seconds: 600 });
    const other = await api.createUser();
    await run(await api.createSpace(other), '2026-10-04T11:00:00Z');
    await action({ action: 'user.limits', target_user_id: other.id, created_at: '2026-10-04T12:00:00Z' });

    const robotArm = { id: arm.id, name: 'robot-arm', type: 'code-server', exists: true };
    const miner = { id: 70001, name: 'miner', type: 'godot', exists: false };
    const entries = await timeline(fern);
    assert.deepEqual(
      entries.map(({ key, ...entry }) => entry),
      [
        { kind: 'run', at: '2026-10-04T10:00:00.000Z', space: robotArm, stopped_at: null, stop_reason: null },
        {
          kind: 'action',
          at: '2026-10-03T13:00:00.000Z',
          action: 'user.limits',
          actor: 'ada',
          details: null,
          reason: null,
        },
        { kind: 'space_deleted', at: '2026-10-03T12:00:00.000Z', space: miner },
        {
          kind: 'action',
          at: '2026-10-02T10:20:00.000Z',
          action: 'space.lock',
          actor: 'ada',
          details: { was_running: true },
          reason: 'Mining',
          space: miner,
        },
        {
          kind: 'run',
          at: '2026-10-02T10:00:00.000Z',
          space: miner,
          stopped_at: '2026-10-02T10:20:00.000Z',
          stop_reason: 'locked',
        },
        { kind: 'space_created', at: '2026-10-02T09:00:00.000Z', space: miner },
        { kind: 'hackatime', at: '2026-10-01T23:59:59.999Z', day: '2026-10-01', seconds: 2400 },
        {
          kind: 'run',
          at: '2026-10-01T10:00:00.000Z',
          space: robotArm,
          stopped_at: '2026-10-01T11:30:00.000Z',
          stop_reason: 'idle',
        },
        { kind: 'space_created', at: '2026-10-01T09:00:00.000Z', space: robotArm },
        { kind: 'sign_in', at: '2026-10-01T08:00:00.000Z', method: 'hackclub' },
        { kind: 'account', at: '2026-10-01T08:00:00.000Z' },
      ],
    );
    assert.equal(new Set(entries.map(({ key }) => key)).size, entries.length);
  });

  test('pages never skip or repeat entries that share a time, to the microsecond', async () => {
    const same = '2026-11-01T12:00:00.123456Z';
    const person = await personAt(same);
    const space = await api.createSpace(person, { created_at: same });
    for (let count = 0; count < 7; count += 1) {
      await run(space, same, { stopped_at: same, stop_reason: 'user' });
      await api.pg('logins').insert({ user_id: person.id, method: 'email', created_at: same });
      await action({ action: 'user.limits', target_user_id: person.id, created_at: same });
      await action({
        action: 'space.lock',
        target_user_id: person.id,
        target_space_id: space.id,
        created_at: `2026-11-01T12:00:00.12345${count}Z`,
      });
    }
    const [whole] = await everyPage(person, { limit: '100' });
    assert.equal(whole.length, 2 + 4 * 7);

    for (const limit of [1, 2, 3, 5, 29, 30]) {
      const pages = await everyPage(person, { limit: String(limit) });
      assert.deepEqual(pages.flat(), whole, `${limit} at a time`);
      assert.ok(pages.every((page, index) => page.length === limit || index === pages.length - 1));
      assert.equal(pages.length, Math.ceil(whole.length / limit));
    }
  });

  test('a page has 50 entries, and something new does not move the ones after it', async () => {
    const person = await personAt('2026-09-01T00:00:00Z');
    const space = await api.createSpace(person, { created_at: '2026-09-01T00:00:01Z' });
    for (let count = 0; count < 60; count += 1) {
      await run(space, new Date(Date.parse('2026-09-02T00:00:00Z') + count * 60_000));
    }
    const first = (await ask(person)).body;
    assert.equal(first.data.length, 50);
    await run(space, '2026-09-05T00:00:00Z');
    const second = (await ask(person, { cursor: first.next_cursor })).body;
    assert.equal(second.data.length, 12);
    assert.equal(second.next_cursor, null);
    assert.ok(second.data.every(({ key }) => first.data.every((entry) => entry.key !== key)));
  });

  test('each permission adds its own entries, and without it they are simply missing', async () => {
    const person = await personAt('2026-10-01T08:00:00Z');
    const space = await api.createSpace(person);
    await api.pg('deleted_spaces').insert({ space_id: 70002, user_id: person.id, type: 'godot' });
    await run(space, '2026-10-01T10:00:00Z');
    await action({ action: 'user.limits', target_user_id: person.id });
    await coded({ user_id: person.id, hour: '2026-10-01T10:00:00Z', seconds: 60, machine: 'desktop' });

    const seen = async (...permissions) => [
      ...new Set(kinds(await timeline(person, {}, await signInWith('users.view', ...permissions)))),
    ];
    assert.deepEqual(await seen(), ['account']);
    assert.deepEqual((await seen('spaces.view')).sort(), ['account', 'run', 'space_created', 'space_deleted']);
    assert.deepEqual(await seen('logs.view'), ['action', 'account']);
    assert.deepEqual(await seen('hackatime.view'), ['hackatime', 'account']);
  });

  test('only superadmins see the timeline of people with a staff role', async () => {
    const colleague = await api.createUser();
    await api.giveRole(colleague, await api.createRole({ permissions: ['stats.view'] }));
    const moderator = await signInWith('users.view', 'spaces.view', 'logs.view', 'hackatime.view');
    const refused = await ask(colleague, {}, moderator);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.message, 'Only superadmins can manage people with roles');
    assert.equal((await ask(colleague)).status, 200);
  });

  test('Hackatime time is added up per day of the viewer, also across a clock change', async () => {
    const person = await personAt('2026-01-01T00:00:00Z');
    for (const [hour, seconds] of [
      ['2026-10-24T21:00:00Z', 10],
      ['2026-10-24T22:00:00Z', 20],
      ['2026-10-25T22:00:00Z', 30],
      ['2026-10-25T23:00:00Z', 40],
      ['2026-10-27T12:00:00Z', 0],
    ]) {
      await coded({ user_id: person.id, hour, seconds });
    }
    const days = async (tz) =>
      (await timeline(person, tz ? { tz } : {}))
        .filter(({ kind }) => kind === 'hackatime')
        .map(({ day, seconds, at }) => [day, seconds, at]);
    assert.deepEqual(await days('Europe/Berlin'), [
      ['2026-10-26', 40, '2026-10-26T22:59:59.999Z'],
      ['2026-10-25', 50, '2026-10-25T22:59:59.999Z'],
      ['2026-10-24', 10, '2026-10-24T21:59:59.999Z'],
    ]);
    const inUtc = [
      ['2026-10-25', 70, '2026-10-25T23:59:59.999Z'],
      ['2026-10-24', 30, '2026-10-24T23:59:59.999Z'],
    ];
    for (const tz of [undefined, 'UTC', 'Not/AZone', '+02:00', "'; drop table users; --"]) {
      assert.deepEqual(await days(tz), inUtc, tz);
    }
  });

  test('Hackatime time counts for the same person as in the Hackatime tab', async () => {
    const person = await personAt('2026-01-01T00:00:00Z');
    const other = await api.createUser();
    const counted = await api.createSpace(person);
    const excluded = await api.createSpace(person, { hackatime_excluded: true });
    await api.pg('hackatime_legacy_machines').insert([
      { machine: 'old-theirs', user_id: person.id },
      { machine: 'old-space', space_id: counted.id },
      { machine: 'old-other', user_id: other.id },
    ]);
    const hour = '2026-10-10T10:00:00Z';
    await coded({ hour, seconds: 1, user_id: person.id, machine: 'a' });
    await coded({ hour, seconds: 2, space_id: counted.id, machine: 'b' });
    await coded({ hour, seconds: 4, machine: 'old-theirs' });
    await coded({ hour, seconds: 8, machine: 'old-space' });
    await coded({ hour, seconds: 16, machine: 'old-other' });
    await coded({ hour, seconds: 32, space_id: excluded.id, user_id: person.id, machine: 'c' });
    await coded({ hour, seconds: 64, space_id: counted.id, user_id: other.id, machine: 'd' });

    const entry = (await timeline(person)).find(({ kind }) => kind === 'hackatime');
    assert.equal(entry.seconds, 1 + 2 + 4 + 8);
  });

  test('an admin whose account is gone is still named, without an email', async () => {
    const person = await personAt('2026-10-01T08:00:00Z');
    const leaver = await api.createUser({ username: 'leaver', is_superadmin: false });
    await action({ action: 'user.limits', target_user_id: person.id, actor_id: leaver.id, actor_email: leaver.email });
    assert.equal((await timeline(person))[0].actor, 'leaver');
    await request('DELETE', `/admin/users/${leaver.id}`, { cookie });
    assert.equal((await timeline(person))[0].actor, `deleted user #${leaver.id}`);
  });

  test('someone with nothing but an account gets one entry, and a made-up page is refused', async () => {
    const person = await personAt('2026-10-01T08:00:00Z');
    assert.deepEqual(kinds(await timeline(person)), ['account']);
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const cursor of ['nonsense', encode([1, 2]), encode(['1; select 1', 1, 1]), encode(['1', 9, 1])]) {
      const refused = await ask(person, { cursor });
      assert.equal(refused.status, 400, cursor);
      assert.equal(refused.body.message, "That page isn't part of this timeline");
    }
    assert.equal((await ask(person, { cursor: encode(['99999999999999999', 1, 1]) })).status, 200);
    assert.equal((await ask({ id: 999999 })).status, 404);
  });
});
