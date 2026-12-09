import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { airtableRecords, needsDatabase } from '../support/environment.js';

describe('signing in with an email or a username', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;

  const emailedCode = (address) =>
    airtableRecords.filter((record) => record.table === 'Spaces Emails' && record.fields.email === address).at(-1)
      ?.fields.code;

  const cooldown = (address) =>
    api
      .pg('verification_codes')
      .where({ email: address })
      .update({ created_at: new Date(Date.now() - 2 * 60 * 1000) });

  const send = (identifier) => request('POST', '/users/send', { body: { identifier } });
  const login = (identifier, address) =>
    request('POST', '/users/login', { body: { identifier, verificationCode: emailedCode(address) } });

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  test('a username sends the code to its account email and only shows a masked address', async () => {
    await api.createUser({ email: 'wally@hackclub.com', username: 'Wally_HC', hackclub_id: 'hca-wally' });
    const sent = await send('wally_hc');
    assert.equal(sent.status, 200);
    assert.deepEqual(sent.body.data, { masked_email: 'w****@h*******.com' });
    assert.ok(emailedCode('wally@hackclub.com'));

    const signedIn = await login('WALLY_HC', 'wally@hackclub.com');
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.body.data.username, 'Wally_HC');
  });

  test('any account with a verified email can sign in with its email, not only club members', async () => {
    await api.createUser({ email: 'joined-with-hca@example.com', username: 'hcauser', hackclub_id: 'hca-1' });
    const sent = await send('Joined-With-HCA@example.com');
    assert.deepEqual(sent.body.data, { email: 'joined-with-hca@example.com' });
    assert.equal((await login('joined-with-hca@example.com', 'joined-with-hca@example.com')).status, 200);
  });

  test('an unknown username or an unverified one gets a clear answer and no email', async () => {
    const before = airtableRecords.length;
    const unknown = await send('nobody_here');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, 'username_not_found');

    await api.createUser({ email: 'typo@example.com', username: 'attendee', email_verified_at: null });
    const unverified = await send('attendee');
    assert.equal(unverified.status, 409);
    assert.equal(unverified.body.code, 'email_not_verified');
    assert.equal(airtableRecords.length, before);
  });

  test("signing in with an unverified account's email proves it and verifies it", async () => {
    await api.createUser({ email: 'mine@example.com', username: 'eventkid', email_verified_at: null });
    assert.equal((await send('mine@example.com')).status, 200);
    const signedIn = await login('mine@example.com', 'mine@example.com');
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.body.data.username, 'eventkid');
    assert.ok((await api.pg('users').where({ username: 'eventkid' }).first()).email_verified_at);
  });

  test('several unverified accounts on one email are not guessed between', async () => {
    await api.createUser({ email: 'shared@example.com', username: 'first_kid', email_verified_at: null });
    await api.createUser({ email: 'shared@example.com', username: 'second_kid', email_verified_at: null });
    await send('shared@example.com');
    const signedIn = await login('shared@example.com', 'shared@example.com');
    assert.equal(signedIn.status, 409);
    assert.equal(signedIn.body.code, 'email_ambiguous');
  });

  test('an email with no account at all says so, so the page can offer to sign up', async () => {
    await cooldown('new@example.com');
    await send('new@example.com');
    const signedIn = await login('new@example.com', 'new@example.com');
    assert.equal(signedIn.status, 404);
    assert.equal(signedIn.body.code, 'no_account');
  });

  test('a mistyped email is refused before anything is sent', async () => {
    const sent = await send('not an email@');
    assert.equal(sent.status, 400);
    assert.equal(sent.body.code, 'email_invalid');
  });
});
