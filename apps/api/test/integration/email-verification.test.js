import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { airtableRecords, needsDatabase } from '../support/environment.js';

describe('verifying an account email', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let cookie;

  const emailedCode = (address) =>
    airtableRecords.filter((record) => record.table === 'Spaces Emails' && record.fields.email === address).at(-1)
      ?.fields.code;

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    await api.createUser({ email: 'owner@example.com', username: 'owner' });
    cookie = await api.signIn(
      await api.createUser({ email: 'tpyo@example.com', username: 'attendee', email_verified_at: null }),
    );
  });

  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    stop?.();
  });

  test('an unverified account is told so', async () => {
    const me = (await request('GET', '/users/me', { cookie })).body.data;
    assert.equal(me.email_verified, false);
  });

  test('a typo can be fixed, but not to an email another account owns', async () => {
    const taken = await request('PATCH', '/users/me/email', { cookie, body: { email: 'owner@example.com' } });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.code, 'email_taken');

    const fixed = await request('PATCH', '/users/me/email', { cookie, body: { email: 'Typo@Example.com' } });
    assert.equal(fixed.status, 200);
    assert.deepEqual(fixed.body.data, { email: 'typo@example.com', email_verified: false });
  });

  test('the emailed code verifies the email, and then it can no longer be changed here', async () => {
    assert.equal((await request('POST', '/users/me/email/send', { cookie })).status, 200);
    const wrong = await request('POST', '/users/me/email/verify', {
      cookie,
      body: { verificationCode: emailedCode('typo@example.com') === 111111 ? '222222' : '111111' },
    });
    assert.equal(wrong.status, 400);

    const verified = await request('POST', '/users/me/email/verify', {
      cookie,
      body: { verificationCode: String(emailedCode('typo@example.com')) },
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.data.email_verified, true);

    const change = await request('PATCH', '/users/me/email', { cookie, body: { email: 'other@example.com' } });
    assert.equal(change.status, 409);
    assert.equal(change.body.code, 'email_already_verified');
    assert.equal((await request('POST', '/users/me/email/send', { cookie })).body.code, 'email_already_verified');
  });

  test("an email someone else verified first can't be verified again", async () => {
    const late = await api.signIn(
      await api.createUser({ email: 'owner@example.com', username: 'late', email_verified_at: null }),
    );
    const sent = await request('POST', '/users/me/email/send', { cookie: late });
    assert.equal(sent.status, 409);
    assert.equal(sent.body.code, 'email_taken');
  });
});
