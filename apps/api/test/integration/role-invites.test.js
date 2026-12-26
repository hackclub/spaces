import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('roles promised to an email', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let superadmin;
  let adminCookie;
  let helper;
  let giver;
  let granter;
  let granterCookie;
  let promises = 0;

  const promise = async (cookie, role, granted = true) => {
    promises += granted ? 1 : 0;
    const email = `promised${promises}@example.com`;
    const answer = await request('PUT', '/admin/role-invites', { cookie, body: { email, roleId: role.id, granted } });
    assert.equal(answer.status, 200);
    return email;
  };
  const waiting = async (email) => Boolean(await api.pg('role_invites').where({ email }).first());
  const logged = (email) =>
    api.pg('admin_actions').where({ action: 'user.roles', target_email: email }).orderBy('id', 'desc').first();
  const firstSignIn = async (email) => {
    const user = await api.createUser({ email });
    await api.signIn(user);
    return user;
  };
  const rolesOf = async (user) => (await api.pg('user_roles').where('user_id', user.id)).map((row) => row.role_id);

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    superadmin = await api.createUser({ is_superadmin: true });
    adminCookie = await api.signIn(superadmin);
    helper = await api.createRole({ permissions: ['spaces.skip_verification'] });
    giver = await api.createRole({ grants: [helper.id] });
  });

  after(() => stop?.());

  beforeEach(async () => {
    granter = await api.createUser();
    await api.giveRole(granter, giver);
    granterCookie = await api.signIn(granter);
  });

  test('a promised role is given at the first sign-in and logged under the person who promised it', async () => {
    const email = await promise(granterCookie, helper);
    const user = await firstSignIn(email);

    assert.deepEqual(await rolesOf(user), [helper.id]);
    assert.equal(await waiting(email), false);
    const entry = await logged(email);
    assert.equal(entry.actor_id, granter.id);
    assert.equal(entry.target_user_id, user.id);
    assert.deepEqual(entry.details, { added: [helper.name], removed: [] });
    assert.match(entry.reason, /Promised earlier/);
  });

  test('a promised staff role waits for a Hack Club Auth sign-in', async () => {
    const staff = await api.createRole({ permissions: ['users.view'] });
    const email = await promise(adminCookie, staff);
    const user = await firstSignIn(email);
    assert.deepEqual(await rolesOf(user), []);
    assert.equal(await waiting(email), true);

    const { createSession } = await import('../../src/modules/sessions/sessions.service.js');
    await createSession(user.id, 'hackclub');
    assert.deepEqual(await rolesOf(user), [staff.id]);
    assert.equal(await waiting(email), false);
  });

  test('losing the role that allows it cancels what someone promised, and leaves what others promised', async () => {
    const lost = await promise(granterCookie, helper);
    const kept = await promise(adminCookie, helper);
    const removed = await request('PUT', `/admin/users/${granter.id}/roles`, {
      cookie: adminCookie,
      body: { roleIds: [] },
    });
    assert.equal(removed.status, 200);

    assert.equal(await waiting(lost), false);
    assert.equal(await waiting(kept), true);
    const entry = await logged(lost);
    assert.equal(entry.actor_id, superadmin.id);
    assert.deepEqual(entry.details, { added: [], removed: [helper.name], waiting_for_login: true });
    assert.deepEqual(await rolesOf(await firstSignIn(lost)), []);
  });

  test('every way of taking the role away cancels the promises', async () => {
    const ways = [
      () => request('DELETE', `/admin/roles/${giver.id}/members/${granter.id}`, { cookie: adminCookie }),
      () =>
        request('POST', `/admin/users/${granter.id}/grant-role`, {
          cookie: adminCookie,
          body: { roleId: giver.id, granted: false },
        }),
      () =>
        request('PUT', '/admin/role-invites', {
          cookie: adminCookie,
          body: { email: granter.email, roleId: giver.id, granted: false },
        }),
      () => request('DELETE', `/admin/users/${granter.id}`, { cookie: adminCookie }),
    ];
    for (const takeAway of ways) {
      const email = await promise(granterCookie, helper);
      assert.equal((await takeAway()).status, 200);
      assert.equal(await waiting(email), false);
      if (await api.pg('users').where('id', granter.id).first()) await api.giveRole(granter, giver);
    }
  });

  test('a superadmin who is no longer one loses the promises only superadmins can make', async () => {
    const former = await api.createUser({ is_superadmin: true });
    const email = await promise(await api.signIn(former), giver);
    const answer = await request('POST', `/admin/users/${former.id}/superadmin`, {
      cookie: adminCookie,
      body: { is_superadmin: false },
    });
    assert.equal(answer.status, 200);
    assert.equal(await waiting(email), false);
  });

  test('a role that can no longer give another one cancels the promises made with it', async () => {
    const email = await promise(granterCookie, helper);
    const edit = (grants) =>
      request('PATCH', `/admin/roles/${giver.id}`, {
        cookie: adminCookie,
        body: { grants, permissions: ['stats.view'] },
      });
    assert.equal((await edit([])).status, 200);
    assert.equal(await waiting(email), false);
    assert.equal((await edit([helper.id])).status, 200);
  });

  test('a promise left by someone who lost the right some other way is dropped at sign-in, and logged', async () => {
    const email = await promise(granterCookie, helper);
    await api.pg('user_roles').where('user_id', granter.id).delete();
    const user = await firstSignIn(email);
    assert.deepEqual(await rolesOf(user), []);
    assert.equal(await waiting(email), false);
    assert.equal((await logged(email)).details.waiting_for_login, true);
  });
});
