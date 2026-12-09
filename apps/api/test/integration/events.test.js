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
      'Max people': null,
      'Ended at': null,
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

    const wrong = await request('POST', '/users/event', { body: { code: 'WRONGCODE' } });
    assert.equal(wrong.status, 403);
  });

  test('an unknown event is a 404', async () => {
    assert.equal(
      (await request('PATCH', '/admin/events/recNope', { cookie: organizer, body: { status: 'Active' } })).status,
      404,
    );
    assert.equal((await request('GET', '/admin/events/not-an-id/attendees', { cookie: organizer })).status, 400);
  });
});
