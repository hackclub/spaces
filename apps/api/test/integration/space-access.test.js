import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { airtableRecords, needsDatabase } from '../support/environment.js';

const DAY = 24 * 60 * 60 * 1000;

describe('who can create and start spaces', { skip: needsDatabase }, () => {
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

  const access = async (cookie) => (await request('GET', '/users/me', { cookie })).body.data.access;
  const create = (cookie) => request('POST', '/spaces', { cookie, body: { type: 'code-server', name: 'try' } });

  const endedDaysAgo = async (days) => {
    const record = airtableRecords.find((row) => row.id === event.id);
    record.fields.Status = 'Ended';
    record.fields['Ended at'] = new Date(Date.now() - days * DAY).toISOString();
    await request('GET', '/admin/events', { cookie: organizer });
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    organizer = await withPermissions(['events.manage']);
    event = (
      await request('POST', '/admin/events', {
        cookie: organizer,
        body: { name: 'Library workshop', status: 'Active' },
      })
    ).body.data;
  });

  after(() => stop?.());

  test('someone with no club, no Hack Club and no event is asked to connect Hack Club', async () => {
    const cookie = await api.signIn(
      await api.createUser({ hackclub_verification_status: null, email: 'nobody@example.com' }),
    );
    assert.deepEqual(await access(cookie), {
      ok: false,
      reason: 'needs_hackclub',
      verification_status: null,
      event: null,
    });
    const refused = await create(cookie);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'access_required');
    assert.equal(refused.body.reason, 'needs_hackclub');
  });

  test('someone with Hack Club connected but not verified is asked to finish verifying', async () => {
    const cookie = await api.signIn(
      await api.createUser({ hackclub_id: 'hca-unverified', hackclub_verification_status: 'needs_submission' }),
    );
    const state = await access(cookie);
    assert.equal(state.reason, 'needs_verification');
    assert.equal(state.verification_status, 'needs_submission');
  });

  test("a verified status on an unconfirmed email that isn't linked to Hack Club doesn't count", async () => {
    const cookie = await api.signIn(
      await api.createUser({ email_verified_at: null, hackclub_verification_status: 'verified_eligible' }),
    );
    assert.equal((await access(cookie)).ok, false);
  });

  test('an attendee has access while the event is active and for 2 days after it ends, then not to start spaces', async () => {
    const attendee = await api.createUser({ hackclub_verification_status: null, email_verified_at: null });
    await api.pg('event_attendees').insert({ event_id: event.id, user_id: attendee.id, event_name: event.name });
    const space = await api.createSpace(attendee);
    const cookie = await api.signIn(attendee);

    assert.deepEqual(await access(cookie), {
      ok: true,
      via: 'event',
      event: { name: 'Library workshop', until: null },
    });

    await endedDaysAgo(1);
    const grace = await access(cookie);
    assert.equal(grace.ok, true);
    assert.ok(Date.parse(grace.event.until) > Date.now());

    await endedDaysAgo(3);
    const ended = await access(cookie);
    assert.equal(ended.ok, false);
    assert.equal(ended.reason, 'needs_hackclub');
    assert.equal(ended.event.name, 'Library workshop');

    const start = await request('POST', `/spaces/${space.id}/start`, { cookie });
    assert.equal(start.status, 403);
    assert.equal(start.body.code, 'access_required');
  });

  test('ending an event from the admin panel records when it ended', async () => {
    const other = (
      await request('POST', '/admin/events', { cookie: organizer, body: { name: 'Hackathon', status: 'Active' } })
    ).body.data;
    const ended = await request('PATCH', `/admin/events/${other.id}`, { cookie: organizer, body: { status: 'Ended' } });
    assert.ok(Date.now() - Date.parse(ended.body.data.endedAt) < 60 * 1000);
    const reopened = await request('PATCH', `/admin/events/${other.id}`, {
      cookie: organizer,
      body: { status: 'Active' },
    });
    assert.equal(reopened.body.data.endedAt, null);
  });
});
