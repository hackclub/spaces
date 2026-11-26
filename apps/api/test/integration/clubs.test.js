import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('club memberships', { skip: needsDatabase }, () => {
  let api;
  let clubs;
  let stop;

  before(async () => {
    api = await import('../support/api.js');
    clubs = await import('../../src/modules/clubs/clubs.service.js');
    await api.resetDatabase();
    ({ stop } = await api.startApi());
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
