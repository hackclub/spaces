import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { startHackClubAuth } from '../support/hackclub-auth.js';

describe('signing in with Hack Club Auth', { skip: needsDatabase }, () => {
  let api;
  let baseUrl;
  let hackClub;
  let request;
  let stop;

  const count = async () =>
    (await api.pg('rate_limits').where('key', 'like', 'oauth-login-ip:%').first('hits'))?.hits ?? 0;

  before(async () => {
    hackClub = await startHackClubAuth();
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ baseUrl, request, stop } = await api.startApi());
  });

  after(async () => {
    await stop?.();
    await hackClub?.stop();
  });

  beforeEach(() => api.pg('rate_limits').delete());

  test('it creates the account once and signs it in again after that', async () => {
    const person = { id: 'ident!one', email: 'one@example.com' };
    for (let i = 0; i < 2; i++) {
      const { finished, cookies } = await hackClub.signIn(baseUrl, person);
      assert.equal(finished.headers.get('location'), '/#oauth_success=true');
      const session = cookies.find((cookie) => cookie.includes('auth_token='));
      const me = await request('GET', '/users/me', { cookie: session.split(';')[0] });
      assert.equal(me.body.data.email, person.email);
    }
    assert.equal((await api.pg('users').where('email', person.email)).length, 1);
  });

  describe('in production', () => {
    const environment = process.env.NODE_ENV;
    const person = { id: 'ident!prod', email: 'prod@example.com' };
    const isCleared = (cookie) => Date.parse(cookie.match(/; Expires=([^;]+)/)?.[1]) <= Date.now();

    beforeEach(() => {
      process.env.NODE_ENV = 'production';
    });

    afterEach(() => {
      if (environment === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = environment;
    });

    test('its cookies can only be set by this exact site', async () => {
      const { started, cookies } = await hackClub.signIn(baseUrl, person);
      const kept = [...started.headers.getSetCookie(), ...cookies].filter((cookie) => !isCleared(cookie));
      assert.deepEqual(
        kept.map((cookie) => cookie.split('=')[0]),
        ['__Host-oauth_state', '__Host-auth_token'],
      );
      for (const cookie of kept) {
        assert.match(cookie, /; Path=\/(;|$)/);
        assert.match(cookie, /; Secure(;|$)/);
        assert.match(cookie, /; HttpOnly(;|$)/);
        assert.doesNotMatch(cookie, /; Domain=/i);
      }
      assert.ok(cookies.some((cookie) => cookie.startsWith('auth_token=;')));
    });

    test('a sign-in from before the new name keeps working for a while', async (t) => {
      const { cookies } = await hackClub.signIn(baseUrl, person);
      const token = cookies
        .find((cookie) => cookie.startsWith('__Host-auth_token='))
        .split(';')[0]
        .split('=')[1];
      const { readSessionCookie } = await import('../../src/lib/http/cookies.js');
      const old = { cookies: { auth_token: token } };

      t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01') });
      assert.equal(readSessionCookie(old), token);
      assert.equal(readSessionCookie({ cookies: { auth_token: 'other', '__Host-auth_token': token } }), token);
      t.mock.timers.setTime(Date.parse('2027-02-01'));
      assert.equal(readSessionCookie(old), null);
    });

    test('signing out removes both names', async () => {
      const { cookies } = await hackClub.signIn(baseUrl, person);
      const cookie = cookies.find((value) => value.startsWith('__Host-auth_token=')).split(';')[0];
      assert.equal((await request('GET', '/users/me', { cookie })).status, 200);
      const { headers } = await request('POST', '/users/signout', { cookie });
      assert.deepEqual(
        headers.getSetCookie().map((value) => value.split(';')[0]),
        ['auth_token=', '__Host-auth_token='],
      );
      assert.equal((await request('GET', '/users/me', { cookie })).status, 401);
    });
  });

  test("sign-ins that work don't use up the network's limit, and ones that stop halfway do", async () => {
    for (let i = 0; i < 3; i++) {
      await hackClub.signIn(baseUrl, { id: `ident!class${i}`, email: `class${i}@example.com` });
    }
    assert.equal(await count(), 0);
    await fetch(`${baseUrl}/oauth/hackclub/login`, { redirect: 'manual' });
    assert.equal(await count(), 1);
  });
});
