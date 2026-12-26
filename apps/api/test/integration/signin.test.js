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

  test('a username sends the code to its account email and only shows its first letter', async () => {
    await api.createUser({ email: 'wally@hackclub.com', username: 'Wally_HC', hackclub_id: 'hca-wally' });
    const sent = await send('wally_hc');
    assert.equal(sent.status, 200);
    assert.deepEqual(sent.body.data, { masked_email: 'w*****@*****' });
    assert.ok(emailedCode('wally@hackclub.com'));

    const signedIn = await login('WALLY_HC', 'wally@hackclub.com');
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.body.data.username, 'Wally_HC');
  });

  test('anyone without a staff role can sign in with their email, not only club members', async () => {
    await api.createUser({ email: 'joined-with-hca@example.com', username: 'hcauser', hackclub_id: 'hca-1' });
    const sent = await send('Joined-With-HCA@example.com');
    assert.deepEqual(sent.body.data, { email: 'joined-with-hca@example.com' });
    assert.equal((await login('joined-with-hca@example.com', 'joined-with-hca@example.com')).status, 200);
  });

  test('superadmins and staff have to use Hack Club Auth, and get no code', async () => {
    const superadmin = await api.createUser({ email: 'boss@example.com', username: 'boss', is_superadmin: true });
    const staff = await api.createUser({ email: 'staff@example.com', username: 'staff' });
    await api.giveRole(staff, await api.createRole({ permissions: ['users.view'] }));
    const helper = await api.createUser({ email: 'helper@example.com', username: 'helper' });
    await api.giveRole(helper, await api.createRole({ permissions: ['spaces.skip_verification'] }));

    for (const user of [superadmin, staff]) {
      for (const identifier of [user.username, user.email]) {
        const refused = await send(identifier);
        assert.equal(refused.status, 403);
        assert.equal(refused.body.code, 'use_hackclub');
      }
      assert.equal(emailedCode(user.email), undefined);
    }
    assert.equal((await send(helper.username)).status, 200);
  });

  test('a code sent before someone became staff no longer signs them in', async () => {
    await api.pg('rate_limits').delete();
    const user = await api.createUser({ email: 'promoted@example.com', username: 'promoted' });
    assert.equal((await send(user.email)).status, 200);
    await api.giveRole(user, await api.createRole({ permissions: ['users.view'] }));
    const refused = await login(user.email, user.email);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'use_hackclub');
    const joined = await request('POST', '/users/event/join', {
      body: { code: 'ANYEVENT', email: user.email, verificationCode: emailedCode(user.email) },
    });
    assert.equal(joined.body.code, 'use_hackclub');
  });

  test('an unknown username gets a clear answer and no email', async () => {
    const before = airtableRecords.length;
    const unknown = await send('nobody_here');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, 'username_not_found');
    assert.equal(airtableRecords.length, before);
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
