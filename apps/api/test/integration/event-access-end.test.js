import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { airtableRecords, needsDatabase } from '../support/environment.js';

const DAY = 24 * 60 * 60 * 1000;

describe('when access from an event ends', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let organizer;
  let event;
  let people;

  const runJob = async () => {
    const response = await request('GET', '/cron/event-access', {
      headers: { authorization: 'Bearer test-cron-secret' },
    });
    assert.equal(response.status, 200);
    return response.body.data;
  };

  const running = (user) => api.pg('spaces').where({ user_id: user.id, running: true }).first();

  const attend = async (fields, spaces = []) => {
    const user = await api.createUser({ hackclub_verification_status: null, ...fields });
    await api.pg('event_attendees').insert({ event_id: event.id, user_id: user.id, event_name: event.name });
    for (const space of spaces)
      await api.createSpace(user, { sandbox_name: `space-${user.id}-${space.name}`, ...space });
    return user;
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    const admin = await api.createUser();
    await api.giveRole(admin, await api.createRole({ permissions: ['events.manage'] }));
    organizer = await api.signIn(admin);
    event = (
      await request('POST', '/admin/events', {
        cookie: organizer,
        body: { name: 'Library workshop', status: 'Active' },
      })
    ).body.data;
    people = {
      attendee: await attend({ email: 'fox@example.com' }, [{ name: 'robot', running: true }]),
      verified: await attend({ email: 'owl@example.com', hackclub_verification_status: 'verified_eligible' }, [
        { name: 'garden', running: true },
      ]),
    };
  });

  after(() => stop?.());

  test('nothing stops while the event is active', async () => {
    assert.deepEqual(await runJob(), { stopped: 0, failed: 0 });
    assert.ok(await running(people.attendee));
  });

  test('nothing stops during the 2 days after the event ends', async () => {
    const record = airtableRecords.find((row) => row.id === event.id);
    record.fields.Status = 'Ended';
    record.fields['Ended at'] = new Date(Date.now() - DAY).toISOString();
    await request('GET', '/admin/events', { cookie: organizer });
    assert.deepEqual(await runJob(), { stopped: 0, failed: 0 });
  });

  test('after the 2 days, running spaces of people without other access stop, and accounts stay', async () => {
    const record = airtableRecords.find((row) => row.id === event.id);
    record.fields['Ended at'] = new Date(Date.now() - 3 * DAY).toISOString();
    await request('GET', '/admin/events', { cookie: organizer });

    assert.deepEqual(await runJob(), { stopped: 1, failed: 0 });
    assert.equal(await running(people.attendee), undefined);
    assert.ok(await running(people.verified));
    assert.ok(await api.pg('users').where('id', people.attendee.id).first());
    assert.ok(await api.pg('spaces').where('user_id', people.attendee.id).first());

    assert.deepEqual(await runJob(), { stopped: 0, failed: 0 });
  });

  test('a running space whose owner lost access is stopped even after the event and its attendee list are gone', async () => {
    const orphan = await api.createUser({ hackclub_verification_status: null });
    await api.createSpace(orphan, { sandbox_name: `orphan-${orphan.id}`, running: true });
    assert.deepEqual(await runJob(), { stopped: 1, failed: 0 });
    assert.equal(await running(orphan), undefined);
  });
});
