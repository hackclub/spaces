import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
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

  test("sign-ins that work don't use up the network's limit, and ones that stop halfway do", async () => {
    for (let i = 0; i < 3; i++) {
      await hackClub.signIn(baseUrl, { id: `ident!class${i}`, email: `class${i}@example.com` });
    }
    assert.equal(await count(), 0);
    await fetch(`${baseUrl}/oauth/hackclub/login`, { redirect: 'manual' });
    assert.equal(await count(), 1);
  });
});
