import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import * as environment from '../support/environment.js';

const { needsDatabase } = environment;

describe('club memberships', { skip: needsDatabase }, () => {
  let api;
  let clubs;
  let request;
  let stop;

  before(async () => {
    api = await import('../support/api.js');
    clubs = await import('../../src/modules/clubs/clubs.service.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  const makeClub = async (name) => {
    const [club] = await api.pg('clubs').insert({ club_name: name, display_name: name }).returning('*');
    return club;
  };

  const primaryClubOf = async (userId) =>
    (await api.pg('user_club_memberships').where({ user_id: userId, is_primary: true }).select('club_id')).map(
      (row) => row.club_id,
    );

  test('linking a club the account already has, but not as its primary, makes it the primary', async () => {
    const user = await api.createUser();
    const first = await makeClub('First Club');
    const second = await makeClub('Second Club');

    await clubs.linkUserToClub(user.id, first.id, 'member', 'member_lookup');
    await clubs.linkUserToClub(user.id, second.id, 'member', 'member_lookup');
    assert.deepEqual(await primaryClubOf(user.id), [second.id]);

    await clubs.linkUserToClub(user.id, first.id, 'member', 'member_lookup');
    assert.deepEqual(await primaryClubOf(user.id), [first.id]);
  });

  test('checking again finds your club by email, shows it on your account, and drops it when you leave', async () => {
    const user = await api.createUser({ email: 'member@example.com' });
    const cookie = await api.signIn(user);

    const before = await request('GET', '/users/me', { cookie });
    assert.equal(before.body.data.club, null);

    environment.clubDirectory.set('member@example.com', { role: 'member', club: 'Robotics Club' });
    const joined = await request('POST', '/clubs/refresh', { cookie });
    assert.equal(joined.status, 200);
    assert.equal(joined.body.data.club.name, 'Robotics Club');
    assert.equal(joined.body.data.club.role, 'member');
    assert.deepEqual((await request('GET', '/users/me', { cookie })).body.data.club, {
      name: 'Robotics Club',
      display_name: 'Robotics Club',
      role: 'member',
    });

    environment.clubDirectory.delete('member@example.com');
    const left = await request('POST', '/clubs/refresh', { cookie });
    assert.equal(left.body.data.club, null);
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.club, null);
  });

  test('a leader without a Hack Club account shows as a member', async () => {
    const user = await api.createUser({ email: 'leader@example.com', hackclub_id: null });
    const cookie = await api.signIn(user);
    environment.clubDirectory.set('leader@example.com', { role: 'leader', club: 'Chess Club' });

    const checked = await request('POST', '/clubs/refresh', { cookie });
    assert.equal(checked.body.data.club.role, 'member');
    assert.equal(checked.body.data.club.leaderNeedsHackClub, true);
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.club.role, 'member');
    environment.clubDirectory.delete('leader@example.com');
  });

  test('when the Clubs API is down, checking again fails and keeps the club you had', async () => {
    const user = await api.createUser({ email: 'steady@example.com' });
    const cookie = await api.signIn(user);
    environment.clubDirectory.set('steady@example.com', { role: 'member', club: 'Art Club' });
    await request('POST', '/clubs/refresh', { cookie });

    environment.clubsApi.down = true;
    try {
      assert.equal((await request('POST', '/clubs/refresh', { cookie })).status, 503);
      assert.equal((await request('GET', '/users/me', { cookie })).body.data.club.name, 'Art Club');
    } finally {
      environment.clubsApi.down = false;
      environment.clubDirectory.delete('steady@example.com');
    }
  });

  test('a membership left without a primary becomes the primary when linked again', async () => {
    const user = await api.createUser();
    const club = await makeClub('Orphan Club');
    await api.pg('user_club_memberships').insert({
      user_id: user.id,
      club_id: club.id,
      role: 'member',
      source: 'member_lookup',
      is_primary: false,
    });

    await clubs.linkUserToClub(user.id, club.id, 'member', 'member_lookup');
    assert.deepEqual(await primaryClubOf(user.id), [club.id]);
    assert.equal((await clubs.getUserPrimaryMembership(user.id))?.club_id, club.id);
  });
});
