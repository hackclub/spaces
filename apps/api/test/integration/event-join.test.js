import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('joining an event', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let organizer;
  let event;

  const withPermissions = async (permissions) => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions }));
    return api.signIn(user);
  };

  const join = (body) => request('POST', '/users/event/join', { body: { code: event.code, ...body } });

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    organizer = await withPermissions(['events.manage', 'logs.view']);
    event = (
      await request('POST', '/admin/events', { cookie: organizer, body: { name: 'Library workshop', maxPeople: 2 } })
    ).body.data;
  });

  after(() => stop?.());

  test("an event that isn't active can't be joined", async () => {
    const refused = await join({ username: 'early_bird', email: 'early@example.com' });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'event_inactive');
    await request('PATCH', `/admin/events/${event.id}`, { cookie: organizer, body: { status: 'Active' } });
  });

  test('joining makes an account with an unconfirmed email and signs it in', async () => {
    const joined = await join({ username: 'Pixel_Fox', email: 'Fox@Example.com' });
    assert.equal(joined.status, 201);
    assert.equal(joined.body.data.username, 'Pixel_Fox');
    assert.equal(joined.body.data.event.name, 'Library workshop');

    const cookie = joined.headers.get('set-cookie').split(';')[0];
    const me = (await request('GET', '/users/me', { cookie })).body.data;
    assert.equal(me.email, 'fox@example.com');
    assert.equal(me.email_verified, false);
    assert.equal(me.username_state, 'can_change');
    assert.equal(me.access.via, 'event');

    const user = await api.pg('users').where({ username: 'Pixel_Fox' }).first();
    assert.equal((await api.pg('logins').where({ user_id: user.id }).first()).method, 'event');
    assert.equal((await api.pg('event_attendees').where({ event_id: event.id, user_id: user.id })).length, 1);
  });

  test('a taken username or a bad one is refused', async () => {
    const taken = await join({ username: 'pixel_fox', email: 'other@example.com' });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.code, 'username_taken');
    const bad = await join({ username: 'a b', email: 'other@example.com' });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'username_invalid');
  });

  test('an email with a confirmed account is sent to sign in instead', async () => {
    await api.createUser({ email: 'owner@example.com' });
    const refused = await join({ username: 'second_try', email: 'owner@example.com' });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, 'email_has_account');
    assert.equal(await api.pg('users').where({ username: 'second_try' }).first(), undefined);
  });

  test("an unconfirmed email doesn't block someone else from using it", async () => {
    const joined = await join({ username: 'fox_twin', email: 'fox@example.com' });
    assert.equal(joined.status, 201);
  });

  test('a full event turns new people away but lets attendees back in', async () => {
    const full = await join({ username: 'late_comer', email: 'late@example.com' });
    assert.equal(full.status, 403);
    assert.equal(full.body.code, 'event_full');
    assert.equal((await request('POST', '/users/event', { body: { code: event.code } })).body.code, 'event_full');

    const attendee = await api.pg('users').where({ username: 'Pixel_Fox' }).first();
    const again = await request('POST', '/users/me/event', {
      cookie: await api.signIn(attendee),
      body: { code: event.code },
    });
    assert.equal(again.status, 200);
  });

  test('someone with an account adds the code from their dashboard', async () => {
    await request('PATCH', `/admin/events/${event.id}`, { cookie: organizer, body: { maxPeople: null } });
    const member = await api.createUser({ hackclub_verification_status: null });
    const cookie = await api.signIn(member);
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.access.ok, false);

    const wrong = await request('POST', '/users/me/event', { cookie, body: { code: 'WRONGCODE' } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.code, 'event_inactive');

    const added = await request('POST', '/users/me/event', { cookie, body: { code: event.code.toLowerCase() } });
    assert.equal(added.status, 200);
    assert.equal(added.body.data.event.name, 'Library workshop');
    assert.equal(added.body.data.access.via, 'event');
    assert.equal((await request('POST', '/users/me/event', { body: { code: event.code } })).status, 401);
  });

  test('removing someone from an event is logged with every other change', async () => {
    const user = await api.pg('users').where({ username: 'fox_twin' }).first();
    const removed = await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer });
    assert.equal(removed.status, 200);
    assert.equal(
      (await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer })).status,
      404,
    );
    const left = (await request('GET', `/admin/events/${event.id}/attendees`, { cookie: organizer })).body.data;
    assert.equal(left.attendees.length, 2);

    const actions = await api.pg('admin_actions').where('action', 'like', 'event.%').orderBy('id').pluck('action');
    assert.deepEqual(actions, ['event.create', 'event.update', 'event.update', 'event.remove_attendee']);
  });
});
