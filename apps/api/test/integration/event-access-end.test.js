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

  const notices = () => airtableRecords.filter((record) => record.table === 'Spaces Notices');
  const ending = (user) => api.pg('event_access_endings').where('user_id', user.id).first();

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
      unconfirmed: await attend({ email: 'fox@example.com', email_verified_at: null }, [
        { name: 'robot', running: true },
      ]),
      confirmed: await attend({ email: 'owl@example.com' }, [{ name: 'garden', running: true }]),
      empty: await attend({ email: 'bee@example.com', email_verified_at: null }),
    };
  });

  after(() => stop?.());

  test('nothing happens while the event is active', async () => {
    assert.deepEqual(await runJob(), { ended: 0, noticed: 0, deleted: 0, restored: 0, failed: 0 });
  });

  test('after the 2 days, running spaces stop and one notice goes to unconfirmed emails with spaces', async () => {
    const record = airtableRecords.find((row) => row.id === event.id);
    record.fields.Status = 'Ended';
    record.fields['Ended at'] = new Date(Date.now() - 3 * DAY).toISOString();
    await request('GET', '/admin/events', { cookie: organizer });

    const summary = await runJob();
    assert.equal(summary.ended, 3);
    assert.equal(summary.noticed, 1);
    assert.equal(await api.pg('spaces').where('running', true).first(), undefined);

    assert.equal(notices().length, 1);
    const [notice] = notices();
    assert.equal(notice.fields.email, 'fox@example.com');
    assert.equal(notice.fields.event, 'Library workshop');
    assert.match(notice.fields.link, /\/claim\?token=[0-9a-f]{64}$/);
    assert.equal(notice.fields.spaces, 'VS Code: robot');

    assert.equal((await runJob()).noticed, 0);
    assert.equal(notices().length, 1);
  });

  test('the link keeps the account, confirms its email and signs in, once', async () => {
    const token = new URL(notices()[0].fields.link).searchParams.get('token');
    const claimed = await request('POST', '/users/claim', { body: { token } });
    assert.equal(claimed.status, 200);
    assert.equal(claimed.body.data.username, people.unconfirmed.username);
    const cookie = claimed.headers.get('set-cookie').split(';')[0];
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.email_verified, true);
    assert.equal((await ending(people.unconfirmed)).notice_record_id, null);

    const again = await request('POST', '/users/claim', { body: { token } });
    assert.equal(again.status, 404);
    assert.equal(again.body.code, 'claim_invalid');
  });

  test('30 days after access ends, only unkept unconfirmed accounts are deleted', async () => {
    await api.pg('event_access_endings').update({ delete_after: new Date(Date.now() - DAY) });
    const summary = await runJob();
    assert.equal(summary.deleted, 1);
    assert.equal(await api.pg('users').where('id', people.empty.id).first(), undefined);
    assert.ok(await api.pg('users').where('id', people.unconfirmed.id).first());
    assert.ok(await api.pg('users').where('id', people.confirmed.id).first());
  });

  test('an account that gets access again is no longer tracked', async () => {
    const other = (
      await request('POST', '/admin/events', { cookie: organizer, body: { name: 'Hackathon', status: 'Active' } })
    ).body.data;
    await api
      .pg('event_attendees')
      .insert({ event_id: other.id, user_id: people.confirmed.id, event_name: other.name });
    assert.equal((await runJob()).restored, 1);
    assert.equal(await ending(people.confirmed), undefined);
  });
});
