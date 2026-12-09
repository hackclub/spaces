import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { airtableRecords, needsDatabase } from '../support/environment.js';

describe('event codes', { skip: needsDatabase }, () => {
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

  const emailedCode = (email) =>
    airtableRecords.filter((record) => record.table === 'Spaces Emails' && record.fields.email === email).at(-1)?.fields
      .code;

  const sessionCookie = (response) =>
    response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('auth_token='))
      ?.split(';')[0];

  const setStatus = (status) => request('PATCH', `/admin/events/${event.id}`, { cookie: organizer, body: { status } });

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    organizer = await withPermissions(['events.manage', 'logs.view']);
  });

  after(() => stop?.());

  test('only people who can manage events can see or change them', async () => {
    assert.equal((await request('GET', '/admin/events')).status, 401);
    const cookie = await withPermissions(['beta.manage']);
    assert.equal((await request('GET', '/admin/events', { cookie })).status, 403);
    assert.equal((await request('POST', '/admin/events', { cookie, body: { name: 'Nope' } })).status, 403);
  });

  test('an event gets a generated code and starts as upcoming', async () => {
    const created = await request('POST', '/admin/events', { cookie: organizer, body: { name: 'Library workshop' } });
    assert.equal(created.status, 201);
    event = created.body.data;
    assert.match(event.code, /^[A-Z2-9]{8}$/);
    assert.equal(event.status, 'Upcoming');
    assert.deepEqual(airtableRecords.find((record) => record.id === event.id).fields, {
      Name: 'Library workshop',
      Code: event.code,
      Status: 'Upcoming',
    });

    const listed = await request('GET', '/admin/events', { cookie: organizer });
    assert.deepEqual(
      listed.body.data.map((item) => [item.name, item.attendees]),
      [['Library workshop', 0]],
    );
  });

  test('codes must be unique, ignoring case and dashes', async () => {
    const duplicate = await request('POST', '/admin/events', {
      cookie: organizer,
      body: { name: 'Copy', code: event.code.toLowerCase().replace(/(....)/, '$1-') },
    });
    assert.equal(duplicate.status, 409);
    const bad = await request('POST', '/admin/events', { cookie: organizer, body: { name: 'Bad', status: 'Soon' } });
    assert.equal(bad.status, 400);
  });

  test('only an active event code lets people in', async () => {
    const upcoming = await request('POST', '/users/event', { body: { code: event.code } });
    assert.equal(upcoming.status, 403);
    assert.equal(upcoming.body.code, 'event_inactive');

    assert.equal((await setStatus('Active')).status, 200);
    const active = await request('POST', '/users/event', { body: { code: ` ${event.code.toLowerCase()} ` } });
    assert.equal(active.status, 200);
    assert.equal(active.body.data.name, 'Library workshop');

    const wrong = await request('POST', '/users/send', {
      body: { email: 'nobody@example.com', eventCode: 'WRONGCODE' },
    });
    assert.equal(wrong.status, 403);
  });

  test('someone at the event signs up with an emailed code and can create spaces while the event is active', async () => {
    const email = 'visitor@example.com';
    assert.equal((await request('POST', '/users/send', { body: { email, eventCode: event.code } })).status, 200);

    const signedUp = await request('POST', '/users/signup', {
      body: { email, username: 'visitor', verificationCode: emailedCode(email), eventCode: event.code },
    });
    assert.equal(signedUp.status, 201);
    const cookie = sessionCookie(signedUp);
    const user = await api.pg('users').where({ email }).first();
    assert.equal((await api.pg('sessions').where('user_id', user.id).first()).method, 'event');

    const attendees = await request('GET', `/admin/events/${event.id}/attendees`, { cookie: organizer });
    assert.deepEqual(
      attendees.body.data.attendees.map((attendee) => [attendee.username, attendee.spaces]),
      [['visitor', 0]],
    );

    assert.ok(cookie);
    const allowed = await request('POST', '/spaces', { cookie, body: { type: 'code-server', name: 'workshop' } });
    assert.notEqual(allowed.status, 401);
    assert.notEqual(allowed.body.code, 'verification_required');

    assert.equal((await setStatus('Ended')).status, 200);
    const refused = await request('POST', '/spaces', { cookie, body: { type: 'code-server', name: 'later' } });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'verification_required');

    const lateLogin = await request('POST', '/users/send', { body: { email, eventCode: event.code } });
    assert.equal(lateLogin.status, 403);
  });

  test('a returning attendee signs in again with the code of an active event', async () => {
    assert.equal((await setStatus('Active')).status, 200);
    const email = 'visitor@example.com';
    await api
      .pg('verification_codes')
      .where({ email })
      .update({ created_at: new Date(Date.now() - 2 * 60 * 1000) });
    assert.equal((await request('POST', '/users/send', { body: { email, eventCode: event.code } })).status, 200);
    const login = await request('POST', '/users/login', {
      body: { email, verificationCode: emailedCode(email), eventCode: event.code },
    });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.username, 'visitor');
  });

  test('removing someone from an event is logged with every other change', async () => {
    const user = await api.pg('users').where({ username: 'visitor' }).first();
    const removed = await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer });
    assert.equal(removed.status, 200);
    assert.equal(
      (await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer })).status,
      404,
    );
    assert.equal(
      (await request('GET', `/admin/events/${event.id}/attendees`, { cookie: organizer })).body.data.attendees.length,
      0,
    );

    const actions = await api.pg('admin_actions').where('action', 'like', 'event.%').orderBy('id').pluck('action');
    assert.deepEqual(actions, [
      'event.create',
      'event.update',
      'event.update',
      'event.update',
      'event.remove_attendee',
    ]);
  });

  test('an unknown event is a 404', async () => {
    assert.equal(
      (await request('PATCH', '/admin/events/recNope', { cookie: organizer, body: { status: 'Active' } })).status,
      404,
    );
    assert.equal((await request('GET', '/admin/events/not-an-id/attendees', { cookie: organizer })).status, 400);
  });
});
