import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('loading the account', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let club;
  let event;

  const queriesIn = (response) => Number(/desc="(\d+) quer/.exec(response.headers.get('server-timing') ?? '')?.[1]);

  const load = async (user, extraCookies = '') => {
    const cookie = `${await api.signIn(user)}${extraCookies}`;
    const response = await request('GET', '/users/me', { cookie });
    assert.equal(response.status, 200);
    return { account: response.body.data, queries: queriesIn(response) };
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    [club] = await api.pg('clubs').insert({ club_name: 'robotics', display_name: 'Robotics Club' }).returning('*');
    const organizer = await api.createUser();
    await api.giveRole(organizer, await api.createRole({ permissions: ['events.manage'] }));
    event = (
      await request('POST', '/admin/events', {
        cookie: await api.signIn(organizer),
        body: { name: 'Library workshop', status: 'Active' },
      })
    ).body.data;
  });

  after(() => stop?.());

  test('someone with no club, event or role', async () => {
    const { account, queries } = await load(await api.createUser());
    assert.deepEqual(account.access, { ok: true, via: 'hackclub' });
    assert.equal(account.club, null);
    assert.deepEqual(account.permissions, []);
    assert.equal(account.is_admin, false);
    assert.equal(queries, 2);
  });

  test('a club member', async () => {
    const user = await api.createUser({ hackclub_verification_status: null });
    await api
      .pg('user_club_memberships')
      .insert({ user_id: user.id, club_id: club.id, role: 'member', is_primary: true });
    const { account, queries } = await load(user);
    assert.deepEqual(account.access, { ok: true, via: 'club' });
    assert.deepEqual(account.club, { name: 'robotics', display_name: 'Robotics Club', role: 'member' });
    assert.equal(queries, 2);
  });

  test('someone at an event', async () => {
    const user = await api.createUser({ hackclub_verification_status: null });
    await api.pg('event_attendees').insert({ event_id: event.id, user_id: user.id, event_name: event.name });
    const { account, queries } = await load(user);
    assert.deepEqual(account.access, { ok: true, via: 'event', event: { name: 'Library workshop', until: null } });
    assert.equal(queries, 2);
  });

  test('someone removed from an event has no access through it', async () => {
    const user = await api.createUser({ hackclub_verification_status: null });
    await api
      .pg('event_attendees')
      .insert({ event_id: event.id, user_id: user.id, event_name: event.name, removed_at: new Date() });
    assert.equal((await load(user)).account.access.ok, false);
  });

  test('someone with several roles gets the permissions of all of them', async () => {
    const user = await api.createUser({ hackclub_verification_status: null });
    await api.giveRole(user, await api.createRole({ permissions: ['usage.view'] }));
    await api.giveRole(user, await api.createRole({ permissions: ['spaces.skip_verification'] }));
    const { account, queries } = await load(user);
    assert.deepEqual(account.permissions.sort(), ['spaces.skip_verification', 'usage.view']);
    assert.deepEqual(account.access, { ok: true, via: 'perk' });
    assert.equal(account.is_admin, true);
    assert.equal(queries, 2);
  });

  test('a superadmin, and the same superadmin viewing as a role', async () => {
    const user = await api.createUser({ is_superadmin: true });
    const { account } = await load(user);
    assert.equal(account.is_superadmin, true);
    assert.equal(account.viewing_as, null);

    const role = await api.createRole({ permissions: ['usage.view'] });
    const { account: viewing } = await load(user, `; view_as=${role.id}`);
    assert.equal(viewing.is_superadmin, false);
    assert.deepEqual(viewing.permissions, ['usage.view']);
    assert.deepEqual(viewing.viewing_as, [{ id: role.id, name: role.name }]);
  });

  test('signed-out people get no timing', async () => {
    const refused = await request('GET', '/users/me');
    assert.equal(refused.status, 401);
    assert.equal(refused.headers.get('server-timing'), null);
    const wrongSession = await request('GET', '/users/me', { cookie: 'auth_token=made-up' });
    assert.equal(wrongSession.status, 401);
    assert.equal(wrongSession.headers.get('server-timing'), null);
  });

  test('requests made at the same time count only their own queries', async () => {
    const cookie = await api.signIn(await api.createUser());
    const responses = await Promise.all(Array.from({ length: 5 }, () => request('GET', '/users/me', { cookie })));
    assert.deepEqual(responses.map(queriesIn), [2, 2, 2, 2, 2]);
    assert.match(responses[0].headers.get('server-timing'), /^total;dur=[\d.]+, db;dur=[\d.]+;desc="2 queries"$/);
  });
});
