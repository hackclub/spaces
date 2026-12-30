import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';
import { neverAnswers, recordLogs, speedUpLimits } from '../support/limits.js';

const MINUTE = 60 * 1000;

describe('machines that do not answer', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  /** @type {any} */
  let Sandbox;
  let saved;
  let user;
  const machines = new Map();
  const stuck = new Set();

  /**
   * @param {string} name
   * @param {any} [fields]
   */
  const machine = (name, fields = {}) => {
    /** @type {any} */
    const sandbox = {
      name,
      status: 'running',
      tags: { app: 'spaces' },
      statusUpdatedAt: Date.now(),
      stops: 0,
      runCommand: async () => finished({ exitCode: 1 }),
      stop: async () => {
        sandbox.stops++;
        sandbox.status = 'stopped';
        return {};
      },
      ...fields,
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  const silentSpace = async (name) => {
    const space = await api.createSpace(user, {
      sandbox_name: name,
      running: true,
      started_at: new Date(Date.now() - 120 * MINUTE),
    });
    await api.pg('space_runs').insert({ space_id: space.id, user_id: user.id, type: space.type });
    return space;
  };

  const spaceRow = (space) => api.pg('spaces').where('id', space.id).first();

  const sweep = async () => {
    const { status, body } = await request('GET', '/cron/auto-stop', {
      headers: { authorization: 'Bearer test-cron-secret' },
    });
    assert.equal(status, 200);
    return body.data;
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    ({ Sandbox } = await import('@vercel/sandbox'));
    saved = { get: Sandbox.get, list: Sandbox.list };
    Sandbox.get = async (options) => {
      if (stuck.has(options.name)) return neverAnswers(options);
      if (!machines.has(options.name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return machines.get(options.name);
    };
    Sandbox.list = async () => ({
      async *[Symbol.asyncIterator]() {
        yield* machines.values();
      },
    });
    ({ request, stop } = await api.startApi());
  });

  beforeEach(async () => {
    machines.clear();
    stuck.clear();
    await api.pg('spaces').del();
    user = await api.createUser();
  });

  after(async () => {
    if (saved) Object.assign(Sandbox, saved);
    await stop?.();
  });

  test('a space whose machine cannot be looked up is skipped, logged and left as it was', async (t) => {
    speedUpLimits(t);
    const logs = recordLogs(t);
    const spaces = [];
    for (let index = 0; index < 8; index++) {
      spaces.push(await silentSpace(`space-${index}`));
      machine(`space-${index}`);
    }
    const [first, ...others] = spaces;
    stuck.add('space-0');

    const summary = await sweep();

    assert.equal(summary.failed, 1);
    assert.equal(summary.noReport, 7);
    const row = await spaceRow(first);
    assert.equal(row.running, true);
    assert.equal(row.reserved_at, null);
    for (const space of others) assert.equal((await spaceRow(space)).running, false);
    const failure = logs.find((line) => line.includes('Failed to stop space'));
    assert.match(failure, new RegExp(`spaceId=${first.id} step=find machine`));
  });

  test('one stuck machine does not hold up the spaces after it', async (t) => {
    let answer = () => {};
    const waiting = new Promise((resolve) => {
      answer = () => resolve(undefined);
    });
    const spaces = [];
    for (let index = 0; index < 12; index++) {
      spaces.push(await silentSpace(`space-${index}`));
      machine(`space-${index}`);
    }
    const slow = machines.get('space-0');
    const { stop: works } = slow;
    slow.stop = async () => {
      await waiting;
      return works();
    };

    const sweeping = sweep();
    const others = [...machines.values()].filter((sandbox) => sandbox !== slow);
    t.after(() => answer());
    for (let tries = 0; tries < 100 && !others.every((sandbox) => sandbox.stops === 1); tries++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(others.every((sandbox) => sandbox.stops === 1));
    assert.equal(slow.stops, 0);
    answer();
    assert.equal((await sweeping).noReport, 12);
  });

  test('a stop that runs out of time frees the space, and the next check marks it stopped', async (t) => {
    const limits = speedUpLimits(t);
    const space = await silentSpace('space-a');
    const sandbox = machine('space-a', { stop: neverAnswers });

    const summary = await sweep();

    assert.equal(summary.failed, 1);
    assert.ok(limits.includes(120000));
    const row = await spaceRow(space);
    assert.equal(row.running, true);
    assert.equal(row.reserved_at, null);
    assert.equal(row.transition, null);

    sandbox.status = 'stopped';
    assert.equal((await sweep()).reconciled, 1);
    assert.equal((await spaceRow(space)).running, false);
    assert.ok((await api.pg('space_runs').where('space_id', space.id).first()).stopped_at);
  });

  test('a stop that never reached Vercel is asked for again by the next check', async (t) => {
    speedUpLimits(t);
    const space = await silentSpace('space-a');
    const sandbox = machine('space-a');
    const { stop: works } = sandbox;
    sandbox.stop = neverAnswers;
    assert.equal((await sweep()).failed, 1);

    sandbox.stop = works;
    assert.equal((await sweep()).noReport, 1);
    assert.equal(sandbox.stops, 1);
    assert.equal((await spaceRow(space)).running, false);
  });

  test('a machine left running that will not stop is freed and tried again later', async (t) => {
    const limits = speedUpLimits(t);
    const space = await api.createSpace(user, { sandbox_name: 'space-a' });
    const sandbox = machine('space-a');
    const { stop: works } = sandbox;
    sandbox.stop = neverAnswers;

    assert.deepEqual((await sweep()).hiddenMachines, { stopped: 0, staff: 0, unknown: 0, failed: 1 });
    assert.ok(limits.includes(120000));
    assert.equal((await spaceRow(space)).reserved_at, null);

    sandbox.stop = works;
    assert.equal((await sweep()).hiddenMachines.stopped, 1);
  });

  test('a list of machines that never arrives does not stop the rest of the check', async (t) => {
    speedUpLimits(t);
    const space = await silentSpace('space-a');
    machine('space-a');
    t.mock.method(Sandbox, 'list', neverAnswers);

    const summary = await sweep();

    assert.equal(summary.noReport, 1);
    assert.equal(summary.hiddenMachines.failed, 1);
    assert.equal(typeof summary.expiredSessions, 'number');
    assert.equal(typeof summary.rateLimits, 'number');
    assert.equal((await spaceRow(space)).running, false);
  });
});
