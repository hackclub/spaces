import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('signing out while a space is open', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let tickets;
  let machine;
  let accessUrl;
  let calls;

  const secret = 'a-space-secret';
  const visitorOf = async (cookie) => {
    const opened = await request('POST', `/spaces/${space.id}/open`, { cookie });
    const ticket = new URL(opened.body.data.url).searchParams.get('ticket');
    return JSON.parse(Buffer.from(ticket.split('.')[0], 'base64url').toString()).s;
  };
  let owner;
  let space;
  let cookies;

  before(async () => {
    api = await import('../support/api.js');
    tickets = await import('../../src/lib/space-tickets.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
    machine = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const [payload] = url.searchParams.get('ticket').split('.');
      calls.push({
        method: req.method,
        path: url.pathname,
        ended: JSON.parse(Buffer.from(payload, 'base64url').toString()).s,
      });
      res.writeHead(204);
      res.end();
    });
    await new Promise((resolve) => machine.listen(0, '127.0.0.1', () => resolve(undefined)));
    accessUrl = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (machine.address()).port}`;
  });

  after(async () => {
    await stop?.();
    await new Promise((resolve) => machine?.close(resolve) ?? resolve(undefined));
  });

  beforeEach(async () => {
    calls = [];
    owner = await api.createUser();
    space = await api.createSpace(owner, {
      running: true,
      ticket_login: true,
      access_url: accessUrl,
      run_secret: tickets.sealSpaceSecret(secret),
    });
    await api.createSpace(owner, { sandbox_name: `space-stopped-${owner.id}` });
    cookies = [await api.signIn(owner), await api.signIn(owner), await api.signIn(owner)];
  });

  test('signing out closes what this sign-in opened', async () => {
    const mine = await visitorOf(cookies[0]);
    assert.notEqual(mine, await visitorOf(cookies[1]));
    assert.equal((await request('POST', '/users/signout', { cookie: cookies[0] })).status, 200);
    assert.deepEqual(calls, [{ method: 'POST', path: tickets.END_PATH, ended: [mine] }]);
  });

  test('ending one other session, or all of them, closes what they opened', async () => {
    const visitors = [];
    for (const cookie of cookies) visitors.push(await visitorOf(cookie));
    const sessions = (await request('GET', '/users/sessions', { cookie: cookies[0] })).body.data;
    const other = sessions.find((session) => !session.current);
    await request('DELETE', `/users/sessions/${other.id}`, { cookie: cookies[0] });
    await request('POST', '/users/sessions/sign-out-others', { cookie: cookies[0] });
    assert.deepEqual(calls.flatMap((call) => call.ended).sort(), visitors.slice(1).sort());
  });

  test('staff signing someone out closes everything they had open', async () => {
    const visitors = [];
    for (const cookie of cookies) visitors.push(await visitorOf(cookie));
    const admin = await api.signIn(await api.createUser({ is_superadmin: true }));
    const answer = await request('POST', `/admin/users/${owner.id}/sign-out`, { cookie: admin });
    assert.match(answer.body.message, /3 devices/);
    assert.deepEqual(calls[0].ended.sort(), visitors.sort());
  });

  test("a space that doesn't answer doesn't stop the sign-out", async () => {
    await api.pg('spaces').where('id', space.id).update({ access_url: 'http://127.0.0.1:9' });
    assert.equal((await request('POST', '/users/signout', { cookie: cookies[0] })).status, 200);
    assert.equal((await request('GET', '/users/me', { cookie: cookies[0] })).status, 401);
  });
});
