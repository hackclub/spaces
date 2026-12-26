import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('usernames', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let first;
  let second;

  const rename = (cookie, username) => request('PATCH', '/users/me', { cookie, body: { username } });
  const state = async (cookie) => (await request('GET', '/users/me', { cookie })).body.data.username_state;

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    first = await api.signIn(await api.createUser());
    second = await api.signIn(await api.createUser());
  });

  after(() => stop?.());

  test('a new account is asked to choose a username', async () => {
    assert.equal(await state(first), 'choose');
  });

  test('keeping the made-up name counts as choosing it', async () => {
    const me = (await request('GET', '/users/me', { cookie: second })).body.data;
    const kept = await rename(second, me.username);
    assert.equal(kept.status, 200);
    assert.equal(kept.body.data.username_state, 'can_change');
  });

  test('choosing checks the format, reserved names and names taken in any case', async () => {
    assert.equal((await rename(first, 'ab')).body.code, 'username_invalid');
    assert.equal((await rename(first, 'way_too_long_for_a_username')).body.code, 'username_invalid');
    assert.equal((await rename(first, 'has space')).body.code, 'username_invalid');
    assert.equal((await rename(first, 'Admin')).body.code, 'username_unavailable');
    assert.equal((await rename(first, 'hack_club_team')).body.code, 'username_unavailable');

    const chosen = await rename(first, 'Pixel_Fox');
    assert.equal(chosen.status, 200);
    assert.equal(chosen.body.data.username, 'Pixel_Fox');
    assert.equal(chosen.body.data.username_state, 'can_change');

    const clash = await rename(second, 'pixel_fox');
    assert.equal(clash.status, 409);
    assert.equal(clash.body.code, 'username_taken');
  });

  test('one change is allowed, the old name stays reserved, and then the name is locked', async () => {
    const changed = await rename(first, 'nova');
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.username_state, 'locked');

    assert.equal((await rename(second, 'PIXEL_FOX')).body.code, 'username_taken');

    const again = await rename(first, 'nova2');
    assert.equal(again.status, 403);
    assert.equal(again.body.code, 'username_locked');
    assert.equal((await rename(first, 'nova')).status, 200);
    assert.equal(await state(first), 'locked');
  });

  test('the availability check explains why a name cannot be used', async () => {
    const check = async (username) =>
      (await request('POST', '/users/username/check', { body: { username } })).body.data;
    assert.deepEqual(await check('fresh_name'), { available: true });
    assert.equal((await check('NOVA')).code, 'username_taken');
    assert.equal((await check('pixel_fox')).code, 'username_taken');
    assert.equal((await check('support')).code, 'username_unavailable');
    assert.equal((await check('x')).code, 'username_invalid');
  });

  test("made-up names come from the person's name, or user when it is too short or reserved", async () => {
    const { placeholderUsername } = await import('../../src/modules/users/username.service.js');
    assert.match(await placeholderUsername('Wally Smith'), /^wallysmith[0-9a-f]{8}$/);
    assert.match(await placeholderUsername('Jo'), /^user[0-9a-f]{8}$/);
    assert.match(await placeholderUsername('Admin'), /^user[0-9a-f]{8}$/);
  });
});
