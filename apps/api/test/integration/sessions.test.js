import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { airtableRecords, needsDatabase } from '../support/environment.js';

describe('sign-in and sessions', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  test('a session signs you in until you sign out', async () => {
    const user = await api.createUser();
    const cookie = await api.signIn(user);

    assert.equal((await request('GET', '/users/me')).status, 401);
    assert.equal((await request('GET', '/users/me', { cookie: 'auth_token=not-a-session' })).status, 401);

    const me = await request('GET', '/users/me', { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.username, user.username);
    assert.equal(me.body.data.is_admin, false);

    assert.equal((await request('POST', '/users/signout', { cookie })).status, 200);
    assert.equal((await request('GET', '/users/me', { cookie })).status, 401);
  });

  test('an expired session no longer works', async () => {
    const user = await api.createUser();
    const cookie = await api.signIn(user);
    await api
      .pg('sessions')
      .where('user_id', user.id)
      .update({ expires_at: new Date(Date.now() - 1000) });
    assert.equal((await request('GET', '/users/me', { cookie })).status, 401);
  });

  test('you can see your sessions and end the others, but not the one you are using', async () => {
    const user = await api.createUser();
    const [mine, laptop, phone] = [await api.signIn(user), await api.signIn(user), await api.signIn(user)];

    const listed = await request('GET', '/users/sessions', { cookie: mine });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.data.length, 3);
    const current = listed.body.data.find((session) => session.current);
    assert.equal(listed.body.data.filter((session) => session.current).length, 1);

    assert.equal((await request('DELETE', `/users/sessions/${current.id}`, { cookie: mine })).status, 400);

    const other = listed.body.data.find((session) => !session.current);
    assert.equal((await request('DELETE', `/users/sessions/${other.id}`, { cookie: mine })).status, 200);
    assert.equal((await request('DELETE', `/users/sessions/${other.id}`, { cookie: mine })).status, 404);

    const ended = await request('POST', '/users/sessions/sign-out-others', { cookie: mine });
    assert.equal(ended.body.data.ended, 1);
    assert.equal((await request('GET', '/users/me', { cookie: laptop })).status, 401);
    assert.equal((await request('GET', '/users/me', { cookie: phone })).status, 401);
    assert.equal((await request('GET', '/users/me', { cookie: mine })).status, 200);
  });

  test("you can't see or end someone else's sessions", async () => {
    const [me, them] = [await api.createUser(), await api.createUser()];
    const cookie = await api.signIn(me);
    const theirCookie = await api.signIn(them);
    const [theirs] = (await request('GET', '/users/sessions', { cookie: theirCookie })).body.data;

    assert.equal((await request('GET', '/users/sessions', { cookie })).body.data.length, 1);
    assert.equal((await request('DELETE', `/users/sessions/${theirs.id}`, { cookie })).status, 404);
    assert.equal((await request('GET', '/users/me', { cookie: theirCookie })).status, 200);
  });

  const emailCode = async (email) => {
    assert.equal((await request('POST', '/users/send', { body: { email } })).status, 200);
    const record = airtableRecords.findLast((entry) => entry.fields.email === email);
    return String(record.fields.code);
  };

  test('signing up with an emailed code creates the account and signs you in', async () => {
    const code = await emailCode('new@example.com');

    const wrong = await request('POST', '/users/signup', {
      body: { email: 'new@example.com', username: 'newbie', verificationCode: code === '123456' ? '654321' : '123456' },
    });
    assert.equal(wrong.status, 400);

    const signup = await request('POST', '/users/signup', {
      body: { email: 'new@example.com', username: 'newbie', verificationCode: code },
    });
    assert.equal(signup.status, 201);
    const cookie = signup.headers.get('set-cookie').split(';')[0];
    assert.equal((await request('GET', '/users/me', { cookie })).body.data.email, 'new@example.com');

    const again = await request('POST', '/users/login', { body: { email: 'new@example.com', verificationCode: code } });
    assert.equal(again.status, 400);
  });

  test('two sign-ups racing with the same code create one account', async () => {
    const code = await emailCode('race@example.com');
    const body = { email: 'race@example.com', username: 'racer', verificationCode: code };

    const results = await Promise.all([1, 2, 3].map(() => request('POST', '/users/signup', { body })));
    const statuses = results.map((result) => result.status).sort();

    assert.equal(statuses.filter((status) => status === 201).length, 1);
    assert.ok(
      statuses.every((status) => [201, 400, 409].includes(status)),
      statuses.join(', '),
    );
    assert.equal(Number((await api.pg('users').where('email', 'race@example.com').count('* as count'))[0].count), 1);
  });
});
