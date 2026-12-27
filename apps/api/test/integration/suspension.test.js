import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { airtableRecords, clubDirectory, needsDatabase } from '../support/environment.js';
import { startHackClubAuth } from '../support/hackclub-auth.js';

const SUSPENDED = '/?error=oauth_account_suspended';

describe('suspending an account', { skip: needsDatabase }, () => {
  let api;
  let baseUrl;
  let hackClub;
  let request;
  let stop;
  let staff;
  let staffCookie;
  /** @type {any} */
  let Sandbox;
  let savedGet;
  const machines = new Map();

  const machine = (name, fields = {}) => {
    /** @type {any} */
    const sandbox = {
      name,
      status: 'running',
      stops: 0,
      runCommand: async () => {
        throw new Error('no command needed');
      },
      stop: async () => {
        sandbox.stops++;
        sandbox.status = 'stopped';
        return { snapshot: { id: 'snap-1', sizeBytes: 1000 } };
      },
      ...fields,
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  const suspend = (user, cookie = staffCookie, reason = 'phishing page') =>
    request('POST', `/admin/users/${user.id}/suspend`, { cookie, body: { reason } });
  const unsuspend = (user) => request('POST', `/admin/users/${user.id}/unsuspend`, { cookie: staffCookie });
  const remove = (user) => request('DELETE', `/admin/users/${user.id}`, { cookie: staffCookie });
  const blocks = async () => (await request('GET', '/admin/blocked-sign-ins', { cookie: staffCookie })).body.data;

  const codeFor = async (address) => {
    await api
      .pg('verification_codes')
      .where({ email: address })
      .update({ created_at: new Date(Date.now() - 2 * 60 * 1000) });
    await request('POST', '/users/send', { body: { identifier: address } });
    return airtableRecords
      .filter((record) => record.table === 'Spaces Emails' && record.fields.email === address)
      .at(-1)?.fields.code;
  };
  const emailSignIn = async (address, path = '/users/login') => {
    const verificationCode = await codeFor(address);
    return request('POST', path, {
      body: path === '/users/login' ? { identifier: address, verificationCode } : { email: address, verificationCode },
    });
  };
  const hackClubSignIn = async (person) => (await hackClub.signIn(baseUrl, person)).finished.headers.get('location');

  before(async () => {
    hackClub = await startHackClubAuth();
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ Sandbox } = await import('@vercel/sandbox'));
    savedGet = Sandbox.get;
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return machines.get(name);
    };
    ({ baseUrl, request, stop } = await api.startApi());
    staff = await api.createUser();
    await api.giveRole(
      staff,
      await api.createRole({ permissions: ['users.suspend', 'users.delete', 'users.view', 'logs.view'] }),
    );
    staffCookie = await api.signIn(staff);
  });

  beforeEach(async () => {
    machines.clear();
    await api.pg('rate_limits').delete();
  });

  after(async () => {
    if (savedGet) Sandbox.get = savedGet;
    await stop?.();
    await hackClub?.stop();
  });

  test('it ends their sessions and MCP tokens, stops their spaces and keeps their files', async () => {
    const user = await api.createUser();
    const cookie = await api.signIn(user);
    await api.pg('mcp_tokens').insert({
      user_id: user.id,
      name: 'laptop',
      token_hash: 'some-hash',
      expires_at: new Date(Date.now() + 60_000),
    });
    const spaces = [];
    for (const name of ['space-s1', 'space-s2']) {
      spaces.push(await api.createSpace(user, { sandbox_name: name, running: true, started_at: new Date() }));
      machine(name);
    }

    const { status, body } = await suspend(user);

    assert.equal(status, 200);
    assert.equal(body.message, 'Suspended. Signed out of 1 device and stopped 2 spaces.');
    assert.equal(body.data.runningCount, 0);
    assert.equal((await request('GET', '/users/me', { cookie })).status, 401);
    assert.equal(await api.pg('mcp_tokens').where('user_id', user.id).first(), undefined);
    assert.deepEqual(
      [...machines.values()].map((sandbox) => sandbox.stops),
      [1, 1],
    );
    const rows = await api.pg('spaces').where('user_id', user.id);
    assert.equal(rows.length, spaces.length);
    assert.ok(rows.every((row) => !row.running));

    const listed = await request('GET', `/admin/users?search=${user.username}`, { cookie: staffCookie });
    assert.equal(listed.body.data[0].suspended_reason, 'phishing page');
    const { entries } = (await request('GET', '/admin/logs?action=user.suspend', { cookie: staffCookie })).body.data;
    assert.equal(entries[0].reason, 'phishing page');
  });

  test('a session or MCP token that somehow stays behind does nothing', async () => {
    const { hashToken } = await import('../../src/lib/crypto.js');
    const { findMcpTokenUser } = await import('../../src/modules/mcp/mcp-tokens.repo.js');
    const user = await api.createUser();
    const cookie = await api.signIn(user);
    await api.pg('mcp_tokens').insert({
      user_id: user.id,
      name: 'laptop',
      token_hash: hashToken('left-behind'),
      expires_at: new Date(Date.now() + 60_000),
    });
    assert.ok(await findMcpTokenUser(hashToken('left-behind')));

    await api.pg('users').where('id', user.id).update({ suspended_at: new Date() });

    assert.equal((await request('GET', '/users/me', { cookie })).status, 401);
    assert.equal(await findMcpTokenUser(hashToken('left-behind')), undefined);
  });

  test('neither an emailed code nor Hack Club Auth signs them in, until it is lifted', async () => {
    const person = { id: 'ident!suspended', email: 'suspended@example.com' };
    const user = await api.createUser({ email: person.email, hackclub_id: person.id });
    await suspend(user);

    const refused = await emailSignIn(person.email);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'account_suspended');
    assert.equal(await hackClubSignIn(person), SUSPENDED);
    assert.equal(await api.pg('sessions').where('user_id', user.id).first(), undefined);

    assert.equal((await unsuspend(user)).status, 200);
    assert.equal(await hackClubSignIn(person), '/#oauth_success=true');
    assert.equal((await emailSignIn(person.email)).status, 200);
  });

  test("they can't make a second account with a variation of their email", async () => {
    const user = await api.createUser({ email: 'robot.maker@gmail.com' });
    await suspend(user);
    clubDirectory.set('robotmaker+2@gmail.com', { role: 'member', club: 'Test Club' });

    const refused = await emailSignIn('robotmaker+2@gmail.com', '/users/signup');
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'account_suspended');
    assert.equal(await hackClubSignIn({ id: 'ident!second', email: 'robotmaker+3@gmail.com' }), SUSPENDED);
    assert.equal(await api.pg('users').whereILike('email', 'robotmaker+%').first(), undefined);
  });

  test('once seen with Hack Club Auth, changing the email there does not help', async () => {
    const user = await api.createUser({ email: 'mover@example.com' });
    await suspend(user);

    assert.equal(await hackClubSignIn({ id: 'ident!mover', email: 'mover@example.com' }), SUSPENDED);
    assert.equal(await hackClubSignIn({ id: 'ident!mover', email: 'other-mover@example.com' }), SUSPENDED);
  });

  test("a suspended person can't join an event, and the event keeps its spot", async () => {
    const organizer = await api.createUser();
    await api.giveRole(organizer, await api.createRole({ permissions: ['events.manage'] }));
    const cookie = await api.signIn(organizer);
    const event = (await request('POST', '/admin/events', { cookie, body: { name: 'Workshop', maxPeople: 5 } })).body
      .data;
    await request('PATCH', `/admin/events/${event.id}`, { cookie, body: { status: 'Active' } });
    const user = await api.createUser({ email: 'joiner@example.com' });
    await suspend(user);
    clubDirectory.set('joiner+1@example.com', { role: 'member', club: 'Test Club' });

    for (const address of ['joiner@example.com', 'joiner+1@example.com']) {
      const refused = await request('POST', '/users/event/join', {
        body: { code: event.code, email: address, verificationCode: await codeFor(address) },
      });
      assert.equal(refused.status, 403, address);
      assert.equal(refused.body.code, 'account_suspended', address);
    }
    const { rows } = await api.pg.raw('select count(*)::int as n from event_attendees');
    assert.equal(rows[0].n, 0);
  });

  test('a space that was starting when they were suspended is refused, and a running one is stopped later', async () => {
    const { requireSpaceAccess } = await import('../../src/modules/spaces/access.service.js');
    const user = await api.createUser();
    const space = await api.createSpace(user, {
      sandbox_name: 'space-busy',
      running: true,
      started_at: new Date(),
      reserved_at: new Date(),
      transition: 'starting',
    });
    const sandbox = machine('space-busy');

    const { body } = await suspend(user);
    assert.match(body.message, /Couldn't stop 1 space yet/);
    assert.equal(body.data.runningCount, 1);
    await assert.rejects(requireSpaceAccess(user, { confirmClub: false }), { code: 'account_suspended' });

    await api.pg('spaces').where('id', space.id).update({ reserved_at: null, transition: null });
    const swept = await request('GET', '/cron/auto-stop', { headers: { authorization: 'Bearer test-cron-secret' } });
    assert.equal(swept.status, 200);
    assert.equal(sandbox.stops, 1);
    assert.equal((await api.pg('spaces').where('id', space.id).first()).running, false);
  });

  test('deleting a suspended account keeps them out until the block is removed', async () => {
    const person = { id: 'ident!deleted', email: 'deleted@example.com' };
    const user = await api.createUser({ email: person.email, hackclub_id: person.id });
    await suspend(user);
    assert.deepEqual(await blocks(), []);
    assert.equal((await remove(user)).status, 200);

    const [block] = await blocks();
    assert.equal(block.label, `deleted user #${user.id}`);
    assert.equal(block.blocked_by, staff.username);
    assert.ok(!JSON.stringify(await api.pg('blocked_sign_ins')).includes(person.email));
    assert.equal(await hackClubSignIn({ ...person, email: 'new-address@example.com' }), SUSPENDED);
    assert.equal(await hackClubSignIn({ id: 'ident!other', email: person.email }), SUSPENDED);

    const path = `/admin/blocked-sign-ins/${block.id}`;
    assert.equal((await request('DELETE', path, { cookie: staffCookie })).status, 200);
    assert.equal((await request('DELETE', path, { cookie: staffCookie })).status, 404);
    assert.equal(await hackClubSignIn(person), '/#oauth_success=true');
  });

  test('deleting an account that was not suspended blocks nobody', async () => {
    const person = { id: 'ident!plain', email: 'plain@example.com' };
    const user = await api.createUser({ email: person.email, hackclub_id: person.id });
    await remove(user);
    assert.equal(await hackClubSignIn(person), '/#oauth_success=true');
  });

  test('who and what can be suspended', async () => {
    const user = await api.createUser();
    const superadmin = await api.createUser({ is_superadmin: true });
    const superCookie = await api.signIn(superadmin);
    const colleague = await api.createUser();
    await api.giveRole(colleague, await api.createRole({ permissions: ['users.view'] }));

    assert.equal((await suspend(user, staffCookie, '  ')).status, 400);
    assert.equal((await suspend(staff, superCookie)).status, 200);
    assert.equal((await request('GET', '/users/me', { cookie: staffCookie })).status, 401);
    await request('POST', `/admin/users/${staff.id}/unsuspend`, { cookie: superCookie });
    staffCookie = await api.signIn(staff);

    assert.equal((await suspend(staff)).status, 403);
    assert.equal((await suspend(superadmin, superCookie)).status, 400);
    assert.equal((await suspend(colleague)).status, 403);
    assert.equal((await unsuspend(user)).status, 400);
    assert.equal((await suspend(user)).status, 200);
    assert.equal((await suspend(user)).status, 400);
  });
});
