import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('finding a person or a space from anywhere in the admin panel', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let everything;
  let onlySpaces;
  let onlyUsers;
  let neither;
  const people = {};
  const spaces = {};

  const ask = async (q, cookie = everything) => {
    const { status, body } = await request('GET', `/admin/search?${new URLSearchParams({ q })}`, { cookie });
    assert.equal(status, 200, JSON.stringify(body));
    return body.data;
  };
  const nameOf = ({ kind, user, space }) => (kind === 'person' ? `@${user.username}` : space.name);
  const find = async (q, cookie) => (await ask(q, cookie)).map(nameOf);

  const signInWith = async (...permissions) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions }));
    return api.signIn(user);
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());

    const person = async (id, username, fields = {}) => {
      people[username] = await api.createUser({ id, username, email: `${username}@mail.example`, ...fields });
    };
    await person(4001, 'fern');
    await person(4002, 'Grace', { email: 'Private.Address@school.example' });
    await person(4003, 'grace-hopper');
    await person(4004, 'margrace');
    await person(4005, 'half%off');
    const space = async (id, name, owner, fields = {}) => {
      spaces[name] = await api.createSpace(people[owner], { id, name, sandbox_name: `box-${id}-${owner}`, ...fields });
    };
    await space(4001, 'robot-arm', 'Grace');
    await space(5002, 'robot', 'fern', { type: 'kicad', locked_at: new Date(), locked_reason: 'Report 3' });
    await space(5003, 'old-robot', 'fern');
    await space(5004, 'unfinished', 'fern', { creating: true });
    await space(5005, 'graceful', 'fern');
    everything = await signInWith('users.view', 'spaces.view');
    onlySpaces = await signInWith('spaces.view');
    onlyUsers = await signInWith('users.view');
    neither = await signInWith('stats.view');
  });

  after(() => stop?.());

  test('an ID finds the person and the space that have it, with or without a #', async () => {
    assert.deepEqual(await find('4001'), ['@fern', 'robot-arm']);
    assert.deepEqual(await find(' #4001 '), ['@fern', 'robot-arm']);
    assert.deepEqual(await find('#5002'), ['robot']);
    assert.deepEqual(await find('400'), ['robot-arm']);
    assert.deepEqual(await find('99999999999999999999'), []);
  });

  test('exact matches come first, then the ones that start with it, then the rest', async () => {
    assert.deepEqual(await find('grace'), ['@Grace', '@grace-hopper', 'graceful', '@margrace', 'robot-arm']);
    assert.deepEqual(await find('robot'), ['robot', 'robot-arm', 'old-robot']);
    assert.deepEqual(await find('box-5003-fern'), ['old-robot']);
    assert.deepEqual(await find('BOX-5003-FERN'), ['old-robot']);
    assert.deepEqual(await find('private.address@school.example'), ['@Grace']);
  });

  test('% and _ are only themselves, and spaces still being created are left out', async () => {
    assert.deepEqual(await find('%'), ['@half%off']);
    assert.deepEqual(await find('t_a'), []);
    assert.deepEqual(await find('unfinished'), []);
    assert.deepEqual(await find('5004'), []);
  });

  test('at most five people and five spaces', async () => {
    for (let count = 0; count < 7; count += 1) {
      const user = await api.createUser({ username: `crowd-${count}` });
      await api.createSpace(user, { name: `crowded-${count}` });
    }
    const kinds = (await ask('crowd')).map(({ kind }) => kind);
    assert.deepEqual([kinds.filter((kind) => kind === 'person').length, kinds.length], [5, 10]);
  });

  test('rows are the same as in the users and spaces lists', async () => {
    const cookie = everything;
    const [{ user }] = await ask('#4002');
    const listed = (await request('GET', '/admin/users?search=4002', { cookie })).body.data[0];
    assert.deepEqual(user, listed);
    const [{ space }] = await ask('#5002');
    assert.deepEqual(space, (await request('GET', '/admin/spaces?ids=5002', { cookie })).body.data[0]);
  });

  test('each half needs its own permission', async () => {
    assert.deepEqual(await find('4001', onlyUsers), ['@fern']);
    assert.deepEqual(await find('4001', onlySpaces), ['robot-arm']);
    assert.deepEqual(await find('4001', neither), []);
  });

  test('without the users list, emails are masked and searching never shows that one exists', async () => {
    assert.equal((await ask('robot-arm', onlySpaces))[0].space.email, 'P***@school.example');
    for (const text of [
      'private.address@school.example',
      'private',
      'school.example',
      'P***@school',
      'fern',
      'Grace',
    ]) {
      const found = await ask(text, onlySpaces);
      assert.ok(!JSON.stringify(found).includes('rivate.'), text);
      const words = text.toLowerCase();
      for (const { space } of found) {
        assert.ok(space.name.toLowerCase().includes(words) || space.sandbox_name.toLowerCase().includes(words), text);
      }
    }
    assert.deepEqual(await ask('private.address@school.example', onlySpaces), []);
  });

  test('an empty or very long search is refused', async () => {
    for (const query of ['', '?q=', '?q=%20', `?q=${'a'.repeat(255)}`]) {
      assert.equal((await request('GET', `/admin/search${query}`, { cookie: everything })).status, 400, query);
    }
  });
});
