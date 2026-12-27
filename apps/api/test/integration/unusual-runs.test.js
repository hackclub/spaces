import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;

describe('usage of runs', { skip: needsDatabase }, () => {
  let api;
  let lifecycle;
  let request;
  let stop;
  let cookie;
  let staff;
  let owner;
  /** @type {any} */
  let Sandbox;
  let savedGet;
  const machines = new Map();

  /**
   * @param {string} name
   * @param {any} [options]
   */
  const machine = (name, { status = 'running', cpuMs = 5000, sent = 100, received = 200, ...fields } = {}) => {
    const usage = { networkTransfer: { egress: sent, ingress: received } };
    /** @type {any} */
    const sandbox = {
      name,
      status,
      stops: 0,
      deletes: 0,
      ...(status === 'running' ? {} : { activeCpuUsageMs: cpuMs, ...usage }),
      runCommand: async () => {
        throw new Error('no command needed');
      },
      stop: async () => {
        sandbox.stops++;
        sandbox.status = 'stopped';
        return { activeCpuDurationMs: cpuMs, ...usage, snapshot: { id: 'snap-1', sizeBytes: 1000 } };
      },
      delete: async () => {
        sandbox.deletes++;
        machines.delete(name);
      },
      ...fields,
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  let count = 0;
  const runningSpace = async (fields = {}) => {
    const space = await api.createSpace(owner, {
      sandbox_name: `space-u${++count}`,
      running: true,
      started_at: new Date(),
      ...fields,
    });
    await api
      .pg('space_runs')
      .insert({ space_id: space.id, user_id: owner.id, type: 'vscode', started_at: new Date() });
    return space;
  };
  const runOf = (space) => api.pg('space_runs').where('space_id', space.id).orderBy('id', 'desc').first();
  const numbers = (run) => [run.cpu_ms, run.sent_bytes, run.received_bytes].map((n) => (n === null ? null : Number(n)));

  const pastRun = (space, { cpuHours = 0, sent = 0, daysAgo = 1 } = {}) =>
    api.pg('space_runs').insert({
      space_id: space.id,
      user_id: owner.id,
      type: 'vscode',
      started_at: new Date(Date.now() - daysAgo * DAY - HOUR),
      stopped_at: new Date(Date.now() - daysAgo * DAY),
      cpu_ms: cpuHours * HOUR,
      sent_bytes: sent,
      received_bytes: 10,
    });
  const unusual = async () => (await request('GET', '/admin/unusual-runs', { cookie })).body.data.spaces;
  const check = (space) => request('POST', '/admin/unusual-runs/check', { cookie, body: { space_id: space.id } });

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    savedGet = Sandbox.get;
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return machines.get(name);
    };
    ({ request, stop } = await api.startApi());
    owner = await api.createUser({ email: 'heavy@example.com' });
    staff = await api.createUser();
    await api.giveRole(staff, await api.createRole({ permissions: ['usage.view', 'moderation.lock', 'logs.view'] }));
    cookie = await api.signIn(staff);
  });

  beforeEach(async () => {
    machines.clear();
    await api.pg('space_runs').delete();
  });

  after(async () => {
    if (savedGet) Sandbox.get = savedGet;
    await stop?.();
  });

  test('stopping a space records what the run used', async () => {
    const space = await runningSpace();
    machine(space.sandbox_name, { cpuMs: 7200.6, sent: 3 * GB, received: 5 });

    await lifecycle.stopSpace(owner, space.id);

    const run = await runOf(space);
    assert.equal(run.stop_reason, 'user');
    assert.deepEqual(numbers(run), [7201, 3 * GB, 5]);
  });

  test('a run whose machine reached its time limit is recorded too', async () => {
    const space = await runningSpace();
    machine(space.sandbox_name, { status: 'stopped', cpuMs: 9000 });

    await request('GET', '/cron/auto-stop', { headers: { authorization: 'Bearer test-cron-secret' } });

    const run = await runOf(space);
    assert.equal(run.stop_reason, 'timed-out');
    assert.deepEqual(numbers(run), [9000, 100, 200]);
  });

  test('locking a running space records its run', async () => {
    const space = await runningSpace();
    machine(space.sandbox_name);

    const locked = await request('POST', `/admin/moderation/spaces/${space.id}/lock`, {
      cookie,
      body: { reason: 'Report 1' },
    });

    assert.equal(locked.status, 200);
    const run = await runOf(space);
    assert.equal(run.stop_reason, 'locked');
    assert.deepEqual(numbers(run), [5000, 100, 200]);
  });

  test('deleting a running space reads its numbers first', async () => {
    const space = await runningSpace();
    const sandbox = machine(space.sandbox_name);

    await lifecycle.deleteSpace(owner, space.id);

    assert.equal(sandbox.stops, 1);
    assert.equal(sandbox.deletes, 1);
    assert.deepEqual(numbers(await runOf(space)), [5000, 100, 200]);
  });

  test("a machine that won't stop is still deleted, and a stopped space isn't stopped again", async () => {
    const stuck = await runningSpace();
    const stuckMachine = machine(stuck.sandbox_name, {
      stop: async () => {
        throw new Error('stuck');
      },
    });
    await lifecycle.deleteSpace(owner, stuck.id);
    assert.equal(stuckMachine.deletes, 1);
    assert.deepEqual(numbers(await runOf(stuck)), [null, null, null]);

    const idle = await api.createSpace(owner, { sandbox_name: 'space-idle' });
    const idleMachine = machine('space-idle');
    await lifecycle.deleteSpace(owner, idle.id);
    assert.deepEqual([idleMachine.stops, idleMachine.deletes], [0, 1]);
  });

  test('only runs over a limit are listed, once per space, for 30 days', async () => {
    const [cpu, sent, normal, old] = await Promise.all(
      ['cpu', 'sent', 'normal', 'old'].map((name) => runningSpace({ name })),
    );
    await pastRun(cpu, { cpuHours: 3 });
    await pastRun(cpu, { cpuHours: 6.5, daysAgo: 4 });
    await pastRun(sent, { sent: 2 * GB, daysAgo: 2 });
    await pastRun(normal, { cpuHours: 2.9, sent: 2 * GB - 1 });
    await pastRun(old, { cpuHours: 9, daysAgo: 31 });

    const listed = await unusual();

    assert.deepEqual(
      listed.map((space) => [space.space_name, space.runs, space.cpu_hours, space.sent_bytes]),
      [
        ['cpu', 2, 6.5, 0],
        ['sent', 1, 0, 2 * GB],
      ],
    );
    assert.equal(listed[0].email, 'h***@example.com');
  });

  test('a checked space stays off the list, and the check is logged', async () => {
    const space = await runningSpace({ name: 'renders' });
    await pastRun(space, { cpuHours: 5 });

    assert.equal((await check(space)).status, 200);
    assert.deepEqual(await unusual(), []);
    assert.equal((await check(space)).status, 404);
    await pastRun(space, { cpuHours: 8, daysAgo: 0 });
    assert.deepEqual(await unusual(), []);

    const { entries } = (await request('GET', '/admin/logs?action=space.usage_check', { cookie })).body.data;
    assert.equal(entries[0].target_space_id, space.id);
    assert.equal(entries[0].details.runs, 1);

    await api
      .pg('space_runs')
      .where('space_id', space.id)
      .whereNotNull('checked_at')
      .update({ checked_at: new Date(Date.now() - 31 * DAY) });
    assert.equal((await unusual())[0].runs, 2);
  });

  test('deleted spaces are listed and can be checked', async () => {
    const space = await runningSpace({ name: 'gone' });
    machine(space.sandbox_name, { cpuMs: 4 * HOUR });
    await lifecycle.deleteSpace(owner, space.id);

    const [listed] = await unusual();
    assert.equal(listed.space_name, 'gone');
    assert.equal(listed.space_exists, false);
    assert.equal(listed.cpu_hours, 4);
    assert.equal((await check(space)).status, 200);
    assert.deepEqual(await unusual(), []);
  });

  test('the usage table adds up processor time and data sent', async () => {
    const space = await runningSpace();
    await pastRun(space, { cpuHours: 1.5, sent: GB });
    await pastRun(space, { cpuHours: 1, sent: GB, daysAgo: 2 });

    const { users } = (await request('GET', '/admin/usage?days=7', { cookie })).body.data;
    const row = users.find((user) => user.id === owner.id);
    assert.equal(row.cpu_hours, 2.5);
    assert.equal(row.sent_bytes, 2 * GB);
  });
});
