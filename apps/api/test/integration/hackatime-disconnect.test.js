import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';

const HOUR = 60 * 60 * 1000;

describe('disconnecting Hackatime', { skip: needsDatabase }, () => {
  let api;
  let hackatime;
  let request;
  let stop;
  /** @type {any} */
  let Sandbox;
  let realGet;
  let user;
  const machines = new Map();

  const machine = (name, { status = 'running', broken = false } = {}) => {
    const sandbox = {
      name,
      status,
      scripts: [],
      runCommand: async ({ args }) => {
        sandbox.scripts.push(args.at(-1));
        return finished({ exitCode: broken ? 1 : 0 });
      },
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  const cleared = (sandbox) => sandbox.scripts.filter((script) => /sed -i .*api_key.*\/d/.test(script)).length;

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    hackatime = await import('../../src/modules/spaces/space-hackatime.service.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    realGet = Sandbox.get;
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return machines.get(name);
    };
    ({ request, stop } = await api.startApi());
  });

  beforeEach(async () => {
    machines.clear();
    user = await api.createUser({ hackatime_api_key: 'old-key', hackatime_linked_at: new Date() });
  });

  after(async () => {
    if (realGet) Sandbox.get = realGet;
    await stop?.();
  });

  const running = (name, fields) =>
    api.createSpace(user, { sandbox_name: name, running: true, started_at: new Date(Date.now() - HOUR), ...fields });

  test('the key is removed from every running space, even when one of them fails', async () => {
    await running(`editor-${user.id}`);
    await running(`desktop-${user.id}`, { type: 'godot' });
    await running(`broken-${user.id}`);
    await running(`gone-${user.id}`);
    const editor = machine(`editor-${user.id}`);
    const desktop = machine(`desktop-${user.id}`);
    machine(`broken-${user.id}`, { broken: true });

    const answer = await request('POST', '/oauth/hackatime/unlink', { cookie: await api.signIn(user) });

    assert.equal(answer.status, 200);
    assert.equal(cleared(editor), 1);
    assert.equal(cleared(desktop), 1);
    const row = await api.pg('users').where('id', user.id).first();
    assert.equal(row.hackatime_api_key, null);
    assert.ok(row.hackatime_unlinked_at);
  });

  test('a space that last started before the disconnect loses the key at its next start', async () => {
    const space = await api.createSpace(user, { started_at: new Date(Date.now() - HOUR) });
    await request('POST', '/oauth/hackatime/unlink', { cookie: await api.signIn(user) });
    const unlinked = await api.pg('users').where('id', user.id).first();

    const first = machine('first');
    await hackatime.setUpSpaceHackatime(first, unlinked, space);
    assert.equal(cleared(first), 1);

    const later = machine('later');
    await hackatime.setUpSpaceHackatime(later, unlinked, { ...space, started_at: new Date(Date.now() + 1000) });
    assert.equal(cleared(later), 0);
  });

  test('a key someone set up by hand, or connected again, is left alone', async () => {
    const space = await api.createSpace(user, { started_at: new Date(Date.now() - HOUR) });
    const neverConnected = machine('never');
    await hackatime.setUpSpaceHackatime(neverConnected, { ...user, hackatime_api_key: null }, space);
    assert.equal(cleared(neverConnected), 0);

    const reconnected = machine('again');
    await hackatime.setUpSpaceHackatime(reconnected, { ...user, hackatime_unlinked_at: new Date() }, space);
    assert.equal(cleared(reconnected), 0);
  });
});
