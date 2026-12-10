import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { airtableRecords, needsDatabase } from '../support/environment.js';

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

  const emailedCode = (address) =>
    airtableRecords.filter((record) => record.table === 'Spaces Emails' && record.fields.email === address).at(-1)
      ?.fields.code;

  const join = async (address, { send = true, code } = {}) => {
    if (send) {
      await api
        .pg('verification_codes')
        .where({ email: address.toLowerCase() })
        .update({ created_at: new Date(Date.now() - 2 * 60 * 1000) });
      await request('POST', '/users/send', { body: { identifier: address } });
    }
    return request('POST', '/users/event/join', {
      body: { code: event.code, email: address, verificationCode: code ?? emailedCode(address.toLowerCase()) },
    });
  };

  const cookieOf = (response) => response.headers.get('set-cookie').split(';')[0];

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

  test("an event that isn't active can't be joined, and the code still works after", async () => {
    const refused = await join('early@example.com');
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'event_inactive');
    await request('PATCH', `/admin/events/${event.id}`, { cookie: organizer, body: { status: 'Active' } });
    assert.equal((await join('early@example.com', { send: false })).status, 201);
  });

  test('a wrong emailed code is refused', async () => {
    await request('POST', '/users/send', { body: { identifier: 'fox@example.com' } });
    const refused = await join('fox@example.com', { send: false, code: '000000' });
    assert.equal(refused.status, 400);
    assert.equal(await api.pg('users').where({ email: 'fox@example.com' }).first(), undefined);
  });

  test('a new email makes an account that still has to choose its username, and signs it in', async () => {
    const joined = await join('Fox@Example.com', { send: false });
    assert.equal(joined.status, 201);
    assert.equal(joined.body.data.new_account, true);
    assert.equal(joined.body.data.event.name, 'Library workshop');

    const me = (await request('GET', '/users/me', { cookie: cookieOf(joined) })).body.data;
    assert.equal(me.email, 'fox@example.com');
    assert.equal(me.username_state, 'choose');
    assert.equal(me.access.via, 'event');

    const user = await api.pg('users').where({ email: 'fox@example.com' }).first();
    assert.equal((await api.pg('logins').where({ user_id: user.id }).first()).method, 'event');
    assert.equal((await api.pg('event_attendees').where({ event_id: event.id, user_id: user.id })).length, 1);
  });

  test('a full event turns new people away but lets attendees back in', async () => {
    const full = await join('late@example.com');
    assert.equal(full.status, 403);
    assert.equal(full.body.code, 'event_full');
    assert.equal((await request('POST', '/users/event', { body: { code: event.code } })).body.code, 'event_full');

    const back = await join('fox@example.com');
    assert.equal(back.status, 200);
    assert.equal(back.body.data.new_account, false);
  });

  test('an email that already has an account signs in to it and gets the event', async () => {
    await request('PATCH', `/admin/events/${event.id}`, { cookie: organizer, body: { maxPeople: null } });
    const owner = await api.createUser({ email: 'owner@example.com', username: 'owner_kid' });
    const joined = await join('owner@example.com');
    assert.equal(joined.status, 200);
    assert.equal(joined.body.data.new_account, false);
    assert.equal(joined.body.data.username, 'owner_kid');
    assert.equal((await api.pg('users').where({ email: 'owner@example.com' })).length, 1);
    assert.equal((await api.pg('event_attendees').where({ event_id: event.id, user_id: owner.id })).length, 1);
    const me = (await request('GET', '/users/me', { cookie: cookieOf(joined) })).body.data;
    assert.equal(me.access.via, 'event');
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
    const user = await api.pg('users').where({ email: 'early@example.com' }).first();
    const removed = await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer });
    assert.equal(removed.status, 200);
    assert.equal(
      (await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer })).status,
      404,
    );
    const left = (await request('GET', `/admin/events/${event.id}/attendees`, { cookie: organizer })).body.data;
    assert.equal(left.attendees.length, 3);

    const actions = await api.pg('admin_actions').where('action', 'like', 'event.%').orderBy('id').pluck('action');
    assert.deepEqual(actions, ['event.create', 'event.update', 'event.update', 'event.remove_attendee']);
  });
});
