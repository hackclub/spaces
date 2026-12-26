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

  /**
   * @param {string} address
   * @param {{ send?: boolean, code?: string }} [options]
   */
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

  test('a hold lets its owner in even after the event fills, without taking a spot from anyone else', async () => {
    await api.pg('rate_limits').delete();
    const small = (
      await request('POST', '/admin/events', {
        cookie: organizer,
        body: { name: 'Small workshop', status: 'Active', maxPeople: 1 },
      })
    ).body.data;
    const check = (body) => request('POST', '/users/event', { body: { code: small.code, ...body } });

    const first = await check({ reserve: true });
    assert.equal(first.status, 200);
    const { hold } = first.body.data;
    assert.match(hold, /^[0-9a-f]{64}$/);
    const second = await check({ reserve: true });
    assert.equal(second.status, 200);
    assert.equal(second.body.data.hold, null);
    assert.equal((await check({})).status, 200);
    assert.equal((await check({ reserve: true, hold })).body.data.hold, hold);

    const listed = (await request('GET', '/admin/events', { cookie: organizer })).body.data;
    const row = listed.find((item) => item.id === small.id);
    assert.deepEqual([row.attendees, row.holds], [0, 1]);

    await request('POST', '/users/send', { body: { identifier: 'walk-in@example.com' } });
    const walkIn = await request('POST', '/users/event/join', {
      body: { code: small.code, email: 'walk-in@example.com', verificationCode: emailedCode('walk-in@example.com') },
    });
    assert.equal(walkIn.status, 201);
    assert.equal((await check({})).body.code, 'event_full');
    assert.equal((await check({ reserve: true })).body.code, 'event_full');

    await request('POST', '/users/send', { body: { identifier: 'held@example.com' } });
    const joined = await request('POST', '/users/event/join', {
      body: { code: small.code, email: 'held@example.com', verificationCode: emailedCode('held@example.com'), hold },
    });
    assert.equal(joined.status, 201);
    const after = (await request('GET', '/admin/events', { cookie: organizer })).body.data;
    const done = after.find((item) => item.id === small.id);
    assert.deepEqual([done.attendees, done.holds], [2, 0]);
  });

  test("someone removed from an event loses access, can't rejoin with its code until allowed back, and it's all logged", async () => {
    const user = await api.pg('users').where({ email: 'early@example.com' }).first();
    const removed = await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer });
    assert.equal(removed.status, 200);
    assert.equal(
      (await request('DELETE', `/admin/events/${event.id}/attendees/${user.id}`, { cookie: organizer })).status,
      404,
    );
    const left = (await request('GET', `/admin/events/${event.id}/attendees`, { cookie: organizer })).body.data;
    assert.equal(left.attendees.length, 4);
    assert.ok(left.attendees.find((person) => person.id === user.id).removed_at);
    const listed = (await request('GET', '/admin/events', { cookie: organizer })).body.data;
    assert.equal(listed.find((item) => item.id === event.id).attendees, 3);

    const cookie = await api.signIn(user);
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.access.ok, false);
    const rejoin = await request('POST', '/users/me/event', { cookie, body: { code: event.code } });
    assert.equal(rejoin.status, 403);
    assert.equal(rejoin.body.code, 'event_removed');
    const byEmail = await join('early@example.com');
    assert.equal(byEmail.status, 403);
    assert.equal(byEmail.body.code, 'event_removed');

    const restored = await request('POST', `/admin/events/${event.id}/attendees/${user.id}/restore`, {
      cookie: organizer,
    });
    assert.equal(restored.status, 200);
    assert.equal(
      (await request('POST', `/admin/events/${event.id}/attendees/${user.id}/restore`, { cookie: organizer })).status,
      404,
    );
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.access.via, 'event');
    assert.equal((await request('POST', '/users/me/event', { cookie, body: { code: event.code } })).status, 200);

    const actions = await api.pg('admin_actions').where('action', 'like', 'event.%').orderBy('id').pluck('action');
    assert.deepEqual(actions, [
      'event.create',
      'event.update',
      'event.update',
      'event.create',
      'event.remove_attendee',
      'event.restore_attendee',
    ]);
  });

  test('versions of one address count as one person at an event, and as separate accounts everywhere else', async () => {
    await api.pg('rate_limits').delete();
    const camp = (
      await request('POST', '/admin/events', { cookie: organizer, body: { name: 'Code camp', status: 'Active' } })
    ).body.data;
    const joinCamp = async (address) => {
      await request('POST', '/users/send', { body: { identifier: address } });
      return request('POST', '/users/event/join', {
        body: { code: camp.code, email: address, verificationCode: emailedCode(address) },
      });
    };
    const add = async (user) =>
      request('POST', '/users/me/event', { cookie: await api.signIn(user), body: { code: camp.code } });

    assert.equal((await joinCamp('camper@gmail.com')).status, 201);
    const again = await joinCamp('camp.er+2@gmail.com');
    assert.equal(again.status, 403);
    assert.equal(again.body.code, 'event_joined_already');
    assert.equal(await api.pg('users').where('email', 'camp.er+2@gmail.com').first(), undefined);

    const plain = await api.createUser({ email: 'camper+3@gmail.com', hackclub_verification_status: null });
    const verified = await api.createUser({ email: 'camper+4@gmail.com' });
    assert.equal((await add(plain)).body.code, 'event_joined_already');
    assert.equal((await add(verified)).status, 200);
    assert.equal((await request('GET', '/users/me', { cookie: await api.signIn(plain) })).status, 200);

    const first = await api.pg('users').where('email', 'camper@gmail.com').first();
    await request('DELETE', `/admin/events/${camp.id}/attendees/${first.id}`, { cookie: organizer });
    assert.equal((await add(plain)).body.code, 'event_removed');
    assert.equal((await add(verified)).status, 200);
  });

  test('requests arriving together for the last spot only get one of them in', async () => {
    await api.pg('rate_limits').delete();
    const last = (
      await request('POST', '/admin/events', {
        cookie: organizer,
        body: { name: 'Last spot jam', status: 'Active', maxPeople: 1 },
      })
    ).body.data;
    const holds = await Promise.all(
      Array.from({ length: 6 }, () => request('POST', '/users/event', { body: { code: last.code, reserve: true } })),
    );
    assert.equal(holds.filter((response) => response.body.data?.hold).length, 1);
    assert.equal((await api.pg('event_holds').where('event_id', last.id)).length, 1);

    await api.pg('event_holds').where('event_id', last.id).delete();
    const people = await Promise.all(Array.from({ length: 4 }, () => api.createUser()));
    const cookies = await Promise.all(people.map((person) => api.signIn(person)));
    const added = await Promise.all(
      cookies.map((cookie) => request('POST', '/users/me/event', { cookie, body: { code: last.code } })),
    );
    assert.equal(added.filter((response) => response.status === 200).length, 1);
    assert.equal((await api.pg('event_attendees').where('event_id', last.id)).length, 1);
  });

  test('a hold expires after 10 minutes', async () => {
    await api.pg('rate_limits').delete();
    const brief = (
      await request('POST', '/admin/events', {
        cookie: organizer,
        body: { name: 'Brief workshop', status: 'Active', maxPeople: 1 },
      })
    ).body.data;
    const check = (body) => request('POST', '/users/event', { body: { code: brief.code, ...body } });
    const { hold } = (await check({ reserve: true })).body.data;
    assert.equal((await check({ reserve: true })).body.data.hold, null);

    await api
      .pg('event_holds')
      .where('event_id', brief.id)
      .update({ created_at: new Date(Date.now() - 11 * 60 * 1000) });
    const again = await check({ reserve: true, hold });
    assert.equal(again.status, 200);
    assert.notEqual(again.body.data.hold, hold);
    assert.equal((await api.pg('event_holds').where('event_id', brief.id)).length, 1);
  });

  test('people on one network can all join a busy event, while limits outside events stay', async () => {
    await api.pg('rate_limits').delete();
    const busy = (
      await request('POST', '/admin/events', { cookie: organizer, body: { name: 'Big workshop', status: 'Active' } })
    ).body.data;

    for (let i = 0; i < 12; i++) {
      assert.equal((await request('POST', '/users/event', { body: { code: busy.code } })).status, 200);
    }
    for (let i = 0; i < 25; i++) {
      const sent = await request('POST', '/users/send', {
        body: { identifier: `crowd${i}@example.com`, event: busy.code },
      });
      assert.equal(sent.status, 200);
    }

    const statuses = [];
    for (let i = 0; i < 21; i++) {
      statuses.push((await request('POST', '/users/send', { body: { identifier: `solo${i}@example.com` } })).status);
    }
    assert.equal(statuses.at(-1), 429);
    assert.equal(statuses.filter((status) => status === 200).length, 20);

    const guesses = [];
    for (let i = 0; i < 21; i++) {
      guesses.push((await request('POST', '/users/event', { body: { code: `NOPE${i}` } })).status);
    }
    assert.equal(guesses.at(-1), 429);

    const check = (cookie) => request('POST', '/users/username/check', { cookie, body: { username: 'crowd_kid' } });
    for (let i = 0; i < 60; i++) await check();
    assert.equal((await check()).status, 429);
    assert.equal((await check(await api.signIn(await api.createUser()))).status, 200);
  });

  test('deleting an event ends its access right away, stops spaces of people left without access, and keeps accounts', async () => {
    const doomed = (
      await request('POST', '/admin/events', {
        cookie: organizer,
        body: { name: 'Doomed jam', status: 'Active', maxPeople: 5 },
      })
    ).body.data;
    const attendee = await api.createUser({ hackclub_verification_status: null });
    const verified = await api.createUser({ hackclub_verification_status: 'verified_eligible' });
    for (const user of [attendee, verified]) {
      await api.pg('event_attendees').insert({ event_id: doomed.id, user_id: user.id, event_name: doomed.name });
      await api.createSpace(user, { sandbox_name: `doomed-${user.id}`, running: true });
    }
    await api.pg('rate_limits').delete();
    await request('POST', '/users/event', { body: { code: doomed.code, reserve: true } });
    const cookie = await api.signIn(attendee);
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.access.via, 'event');

    const refused = await request('DELETE', `/admin/events/${doomed.id}`, { cookie });
    assert.equal(refused.status, 403);

    const deleted = await request('DELETE', `/admin/events/${doomed.id}`, { cookie: organizer });
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body.data, { attendees: 2, stopped: 1 });

    assert.equal((await request('GET', '/users/me', { cookie })).body.data.access.ok, false);
    assert.equal((await api.pg('spaces').where('user_id', attendee.id).first()).running, false);
    assert.equal((await api.pg('spaces').where('user_id', verified.id).first()).running, true);
    assert.ok(await api.pg('users').where('id', attendee.id).first());
    assert.equal((await api.pg('event_holds').where('event_id', doomed.id)).length, 0);
    assert.equal((await request('POST', '/users/event', { body: { code: doomed.code } })).body.code, 'event_inactive');
    const listed = (await request('GET', '/admin/events', { cookie: organizer })).body.data;
    assert.equal(
      listed.some((item) => item.id === doomed.id),
      false,
    );
    assert.equal((await request('DELETE', `/admin/events/${doomed.id}`, { cookie: organizer })).status, 404);

    const logged = await api.pg('admin_actions').where('action', 'event.delete').first();
    assert.equal(logged.details.attendees, 2);
  });
});
