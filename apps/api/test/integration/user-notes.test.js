import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { listRoutes } from '../support/routes.js';

const DAY = 24 * 60 * 60 * 1000;
const SECRET = 'the-heron-flies-at-noon';

describe('notes staff write about people', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let served;
  const staff = {};
  const cookies = {};

  const staffWith = async (name, ...permissions) => {
    staff[name] = await api.createUser({ username: name });
    await api.giveRole(staff[name], await api.createRole({ permissions }));
    cookies[name] = await api.signIn(staff[name]);
  };

  const read = async (person, cookie = cookies.moddy) => request('GET', `/admin/users/${person.id}/notes`, { cookie });
  const notesOf = async (person, cookie) => (await read(person, cookie)).body.data;
  const write = (person, body, cookie = cookies.moddy) =>
    request('POST', `/admin/users/${person.id}/notes`, { cookie, body });
  const remove = (person, note, cookie = cookies.moddy) =>
    request('DELETE', `/admin/users/${person.id}/notes/${note.id}`, { cookie });
  const logged = (person) =>
    api.pg('admin_actions').where('target_user_id', person.id).orderBy('id').select('action', 'details', 'reason');

  before(async () => {
    api = await import('../support/api.js');
    served = await listRoutes();
    await api.resetDatabase();
    const started = await api.startApi();
    stop = started.stop;
    let calls = 0;
    request = (method, path, options) => {
      calls += 1;
      const headers = { ...options?.headers, 'x-forwarded-for': `10.1.${calls >> 8}.${calls & 255}` };
      return started.request(method, path, { ...options, headers });
    };
    await staffWith('moddy', 'users.view', 'spaces.view', 'logs.view', 'moderation.lock');
    await staffWith('vera', 'users.view');
    staff.ada = await api.createUser({ username: 'ada', is_superadmin: true });
    cookies.ada = await api.signIn(staff.ada);
  });

  after(() => stop?.());

  test('a note keeps its text, author and time, and the newest comes first', async () => {
    const person = await api.createUser();
    assert.deepEqual(await notesOf(person), []);

    const first = await write(person, { text: '  Asked on Slack.\n\n<b>Second</b> line.  ' });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.text, 'Asked on Slack.\n\n<b>Second</b> line.');
    assert.ok(Math.abs(Date.now() - Date.parse(first.body.data.created_at)) < 60_000);
    await write(person, { text: 'Called home.' }, cookies.vera);

    const notes = await notesOf(person);
    assert.deepEqual(
      notes.map(({ text, author, space, can_delete: canDelete }) => [text, author, space, canDelete]),
      [
        ['Called home.', 'vera', null, false],
        ['Asked on Slack.\n\n<b>Second</b> line.', 'moddy', null, true],
      ],
    );
    assert.deepEqual(notes[1], first.body.data);
    assert.deepEqual(
      (await notesOf(person, cookies.ada)).map((note) => note.can_delete),
      [true, true],
    );
  });

  test('a note needs 1 to 2000 characters', async () => {
    const person = await api.createUser();
    for (const text of [undefined, null, 7, '', ' \n ', '\u0000']) {
      const refused = await write(person, { text });
      assert.equal(refused.status, 400, JSON.stringify(text));
      assert.equal(refused.body.message, 'Write a note first');
    }
    const long = await write(person, { text: 'x'.repeat(2001) });
    assert.equal(long.status, 400);
    assert.equal(long.body.message, 'Keep the note under 2000 characters');

    assert.equal((await write(person, { text: ` ${'x'.repeat(2000)} ` })).status, 201);
    assert.equal((await write(person, { text: 'a\u0000b' })).body.data.text, 'ab');
    assert.equal((await notesOf(person)).length, 2);
  });

  test('a note about a space says which one, also after the space is deleted', async () => {
    const person = await api.createUser();
    const space = await api.createSpace(person, { name: 'robot-arm', type: 'godot' });
    const elsewhere = await api.createSpace(await api.createUser());

    const added = await write(person, { text: 'Very busy.', space_id: space.id });
    assert.deepEqual(added.body.data.space, { id: space.id, name: 'robot-arm', type: 'godot' });
    for (const id of [elsewhere.id, 999999]) {
      const refused = await write(person, { text: 'Not theirs.', space_id: id });
      assert.equal(refused.status, 400);
      assert.equal(refused.body.message, "That space isn't theirs");
    }

    await api.pg('spaces').where('id', space.id).delete();
    await api.pg('deleted_spaces').insert({ space_id: space.id, user_id: person.id, name: 'robot-arm', type: 'godot' });
    assert.deepEqual((await notesOf(person))[0].space, { id: space.id, name: 'robot-arm', type: 'godot' });
    await api.pg('deleted_spaces').where('space_id', space.id).delete();
    assert.deepEqual((await notesOf(person))[0].space, { id: space.id, name: null, type: null });
  });

  test('people delete their own notes, and superadmins any note', async () => {
    const person = await api.createUser();
    const other = await api.createUser();
    const own = (await write(person, { text: 'Mine.' })).body.data;
    const veras = (await write(person, { text: 'From vera.' }, cookies.vera)).body.data;

    const refused = await remove(person, veras);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.message, "Only superadmins can delete other people's notes");
    assert.equal((await remove(other, own)).status, 404);
    assert.equal((await notesOf(person)).length, 2);

    assert.equal((await remove(person, own)).status, 200);
    assert.equal((await remove(person, own)).status, 404);
    assert.equal((await remove(person, veras, cookies.ada)).status, 200);
    assert.deepEqual(await notesOf(person), []);
  });

  test('only superadmins read or write notes about people who have a staff role', async () => {
    const asAda = await write(staff.vera, { text: SECRET }, cookies.ada);
    assert.equal(asAda.status, 201);
    for (const cookie of [cookies.moddy, cookies.vera]) {
      for (const response of [
        await read(staff.vera, cookie),
        await write(staff.vera, { text: 'Hello.' }, cookie),
        await remove(staff.vera, asAda.body.data, cookie),
        await read(staff.ada, cookie),
      ]) {
        assert.equal(response.status, 403);
        assert.equal(response.body.message, 'Only superadmins can manage people with roles');
      }
    }
    assert.equal((await notesOf(staff.vera, cookies.ada)).length, 1);
  });

  test('the admin log says a note was added or deleted, and never what it said', async () => {
    const person = await api.createUser();
    const space = await api.createSpace(person);
    const own = (await write(person, { text: SECRET, space_id: space.id })).body.data;
    const veras = (await write(person, { text: SECRET }, cookies.vera)).body.data;
    await remove(person, own);
    await remove(person, veras, cookies.ada);

    assert.deepEqual(await logged(person), [
      { action: 'user.note_add', details: null, reason: null },
      { action: 'user.note_add', details: null, reason: null },
      { action: 'user.note_delete', details: null, reason: null },
      { action: 'user.note_delete', details: { author: 'vera' }, reason: null },
    ]);
    const about = await api.pg('admin_actions').where('target_space_id', space.id).pluck('action');
    assert.deepEqual(about, ['user.note_add', 'user.note_delete']);
  });

  test('a note outlives its author, and goes with the person it is about', async () => {
    const person = await api.createUser();
    await staffWith('leaver', 'users.view');
    await write(person, { text: 'Before I go.' }, cookies.leaver);

    assert.equal((await request('DELETE', `/admin/users/${staff.leaver.id}`, { cookie: cookies.ada })).status, 200);
    const [note] = await notesOf(person);
    assert.deepEqual([note.text, note.author, note.can_delete], ['Before I go.', null, false]);

    assert.equal((await request('DELETE', `/admin/users/${person.id}`, { cookie: cookies.ada })).status, 200);
    assert.deepEqual(await api.pg('user_notes').where('user_id', person.id), []);
  });

  test('notes are kept for two years', async () => {
    const { applyRetention } = await import('../../src/modules/admin/retention.service.js');
    const person = await api.createUser();
    const old = (await write(person, { text: 'Old.' })).body.data;
    const recent = (await write(person, { text: 'Recent.' })).body.data;
    const age = (note, days) =>
      api
        .pg('user_notes')
        .where('id', note.id)
        .update({ created_at: new Date(Date.now() - days * DAY) });
    await age(old, 731);
    await age(recent, 729);

    assert.equal((await applyRetention()).userNotes, 1);
    assert.deepEqual(
      (await notesOf(person)).map((note) => note.text),
      ['Recent.'],
    );
  });

  test('nothing the person can open has the notes about them, or says there are any', async () => {
    const person = await api.createUser();
    const space = await api.createSpace(person);
    await write(person, { text: SECRET, space_id: space.id });
    const cookie = await api.signIn(person);

    for (const response of [
      await read(person, cookie),
      await write(person, { text: 'Hello.' }, cookie),
      await remove(person, { id: 1 }, cookie),
    ]) {
      assert.equal(response.status, 403);
    }

    const paths = served
      .filter(
        ({ method, path }) =>
          method === 'get' && /^\/api\/v1\/(?!admin|cron)/.test(path) && !/login|callback/.test(path),
      )
      .map(({ path }) =>
        path
          .slice('/api/v1'.length)
          .replace(/:\w*[iI]d\b/g, String(space.id))
          .replace(/:\w+/g, 'x'),
      );
    assert.ok(paths.includes('/users/me') && paths.includes('/spaces/list'), paths.join(' '));
    let answered = 0;
    for (const path of paths) {
      const { status, body } = await request('GET', path, { cookie });
      const text = JSON.stringify(body);
      assert.doesNotMatch(text, new RegExp(SECRET), path);
      assert.doesNotMatch(text, /note/i, path);
      if (status === 200) answered += 1;
    }
    assert.ok(answered >= 5, `only ${answered} answered`);
  });

  test('no other admin page and no admin MCP tool has the notes', async () => {
    const person = await api.createUser();
    const space = await api.createSpace(person);
    await write(person, { text: SECRET, space_id: space.id });

    const paths = served
      .filter(({ method, path }) => method === 'get' && /^\/api\/v1\/admin/.test(path) && !path.endsWith('/notes'))
      .map(({ path }) =>
        path
          .slice('/api/v1'.length)
          .replace(':userId', String(person.id))
          .replace(':spaceId', String(space.id))
          .replace(/:\w+/g, '1'),
      );
    assert.ok(paths.includes('/admin/users') && paths.includes('/admin/logs'));
    for (const path of paths) {
      const { body } = await request('GET', `${path}?q=${person.username}`, { cookie: cookies.ada });
      assert.doesNotMatch(JSON.stringify(body), new RegExp(SECRET), path);
    }

    const { body: created } = await request('POST', '/admin/mcp-tokens', {
      cookie: cookies.ada,
      body: { name: 'Laptop', days: 7, read_only: false },
    });
    const rpc = (method, params = {}) =>
      request('POST', '/mcp', {
        headers: { authorization: `Bearer ${created.data.token}`, accept: 'application/json, text/event-stream' },
        body: { jsonrpc: '2.0', id: 1, method, params },
      });
    const { tools } = (await rpc('tools/list')).body.result;
    assert.ok(tools.length > 0);
    assert.deepEqual(
      tools.filter((tool) => /note/i.test(tool.name)),
      [],
    );
    /** @type {[string, object][]} */
    const calls = [
      ['find_users', { search: person.username }],
      ['find_spaces', { search: String(space.id) }],
      ['get_space', { space_id: space.id }],
      ['read_admin_log', {}],
    ];
    for (const [name, args] of calls) {
      const { result } = (await rpc('tools/call', { name, arguments: args })).body;
      assert.ok(!result.isError, `${name}: ${JSON.stringify(result)}`);
      assert.doesNotMatch(JSON.stringify(result), new RegExp(SECRET), name);
    }
  });
});
