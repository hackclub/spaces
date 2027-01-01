import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';
import { neverAnswers, recordLogs, speedUpLimits } from '../support/limits.js';

const MINUTE = 60 * 1000;

describe('testing whether spaces start', { skip: needsDatabase }, () => {
  let api;
  let request;
  let stop;
  let sandboxes;
  /** @type {any} */
  let Sandbox;
  let saved;
  let machineFields;
  let pageStatus;
  const machines = new Map();
  const created = [];
  const visited = [];

  const notFound = () => Object.assign(new Error('Not found'), { response: { status: 404 } });

  const machine = (options) => {
    const sandbox = {
      name: options.name,
      tags: options.tags,
      status: 'running',
      statusUpdatedAt: Date.now(),
      runCommand: async () => finished(),
      writeFiles: async () => {},
      delete: async () => machines.delete(options.name),
      domain: () => `https://${options.name}.example`,
      ...machineFields,
    };
    machines.set(options.name, sandbox);
    return sandbox;
  };

  const measured = (kind, region, ok, minutesAgo) =>
    api.pg('space_measurements').insert({
      kind,
      type: 'code-server',
      region,
      ok,
      value_ms: 5000,
      created_at: new Date(Date.now() - minutesAgo * MINUTE),
    });

  const tests = () =>
    api.pg('space_measurements').where('kind', 'test').orderBy('id').select('type', 'region', 'ok', 'value_ms');

  const run = async () => {
    const { status, body } = await request('GET', '/cron/test-spaces', {
      headers: { authorization: 'Bearer test-cron-secret' },
    });
    assert.equal(status, 200);
    return body.data;
  };

  const health = async () => {
    const { status, body } = await request('GET', '/health/spaces');
    return { status, body };
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    sandboxes = await import('../../src/integrations/vercel-sandbox.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    saved = { create: Sandbox.create, get: Sandbox.get, list: Sandbox.list, fetch: globalThis.fetch };
    globalThis.fetch = async (url, init) => {
      if (!String(url).endsWith('.example')) return saved.fetch(url, init);
      visited.push({ url: String(url), headers: init?.headers, machines: machines.size });
      return new Response('', { status: pageStatus });
    };
    ({ request, stop } = await api.startApi());
  });

  beforeEach(async () => {
    machines.clear();
    created.length = 0;
    visited.length = 0;
    machineFields = {};
    pageStatus = 401;
    Sandbox.create = async (options) => {
      created.push(options);
      return machine(options);
    };
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw notFound();
      return machines.get(name);
    };
    Sandbox.list = async ({ tags }) => {
      const found = [...machines.values()].filter((sandbox) => sandbox.tags.app === (tags?.app ?? sandbox.tags.app));
      return {
        toArray: async () => found,
        async *[Symbol.asyncIterator]() {
          yield* found;
        },
      };
    };
    await api.pg('space_measurements').del();
    await api.pg('rate_limits').del();
  });

  after(async () => {
    if (saved) {
      Object.assign(Sandbox, { create: saved.create, get: saved.get, list: saved.list });
      globalThis.fetch = saved.fetch;
    }
    await stop?.();
  });

  test('the route needs the cron secret', async () => {
    assert.equal((await request('GET', '/cron/test-spaces')).status, 401);
    assert.equal(created.length, 0);
  });

  test('two failed creates get a real VS Code machine there, checked from outside and deleted', async () => {
    await measured('create', 'bom1', false, 9);
    await measured('create', 'bom1', false, 8);
    await measured('start', 'bom1', false, 4);
    await measured('start', 'bom1', false, 3);
    await measured('start', 'bom1', true, 1);

    assert.deepEqual(await run(), { tested: [{ region: 'bom1', ok: true }], leftovers: 0 });

    assert.equal(created.length, 1);
    const [options] = created;
    assert.match(options.name, /^test-space-/);
    assert.equal(options.region, 'bom1');
    assert.deepEqual(options.failoverRegions, ['sin1']);
    assert.equal(options.persistent, false);
    assert.equal(options.snapshotExpiration, undefined);
    assert.equal(options.keepLastSnapshots, undefined);
    assert.equal(options.timeout, 5 * MINUTE);
    assert.deepEqual(options.tags, { app: 'spaces-test' });
    assert.deepEqual(visited, [{ url: `https://${options.name}.example`, headers: undefined, machines: 1 }]);
    assert.equal(machines.size, 0);

    const [row, ...others] = await tests();
    assert.deepEqual(others, []);
    assert.equal(row.type, 'code-server');
    assert.equal(row.region, 'bom1');
    assert.equal(row.ok, true);
    assert.equal(Number((await api.pg('spaces').count('* as n').first()).n), 0);
    assert.equal(Number((await api.pg('space_runs').count('* as n').first()).n), 0);

    assert.deepEqual(await run(), { tested: [], leftovers: 0 });
    assert.equal(created.length, 1);
  });

  test('a region goes down after two failed tests and comes back when one passes', async () => {
    await measured('start', 'bom1', false, 8);
    await measured('start', 'bom1', false, 3);
    await measured('start', 'fra1', true, 1);
    assert.deepEqual(await health(), { status: 200, body: { status: 'up' } });

    pageStatus = 404;
    assert.deepEqual((await run()).tested, [{ region: 'bom1', ok: false }]);
    assert.equal(machines.size, 0);
    assert.deepEqual(await health(), { status: 200, body: { status: 'up' } });

    assert.deepEqual((await run()).tested, [{ region: 'bom1', ok: false }]);
    assert.deepEqual(await health(), { status: 503, body: { status: 'down', regions: ['bom1'] } });

    pageStatus = 401;
    assert.deepEqual((await run()).tested, [{ region: 'bom1', ok: true }]);
    assert.deepEqual(await health(), { status: 200, body: { status: 'up' } });
  });

  test('people starting spaces there does not bring a region back, a passed test does', async () => {
    await measured('test', 'bom1', false, 10);
    await measured('test', 'bom1', false, 5);
    await measured('start', 'bom1', true, 0);
    assert.equal((await health()).status, 503);
    assert.deepEqual((await run()).tested, [{ region: 'bom1', ok: true }]);
    assert.deepEqual(await health(), { status: 200, body: { status: 'up' } });
  });

  test('a page that answers without a sign-in fails the test', async () => {
    pageStatus = 200;
    assert.equal((await run()).tested[0].ok, false);
    assert.equal(machines.size, 0);
  });

  test('a machine that breaks while it is set up is deleted', async () => {
    machineFields = { runCommand: async () => finished({ exitCode: 1 }) };
    assert.equal((await run()).tested[0].ok, false);
    assert.equal(visited.length, 0);
    assert.equal(machines.size, 0);
  });

  test('a machine that hangs fails after 90 seconds and is deleted', async (t) => {
    const limits = speedUpLimits(t);
    const neverEnds = ({ signal }) =>
      Object.assign(
        (async function* () {
          yield { stream: 'stdout', data: 'installing\n' };
          await neverAnswers({ signal });
        })(),
        { close: () => {} },
      );
    machineFields = { runCommand: async () => ({ ...finished(), logs: neverEnds, wait: neverAnswers }) };
    assert.equal((await run()).tested[0].ok, false);
    assert.ok(limits.includes(90 * 1000));
    assert.equal(machines.size, 0);
    assert.equal((await tests()).length, 1);
  });

  test('a create that never answers counts as a failure and leaves no machine', async (t) => {
    speedUpLimits(t);
    Sandbox.create = async (options) => {
      machine(options);
      return neverAnswers(options);
    };
    assert.equal((await run()).tested[0].ok, false);
    assert.equal(machines.size, 0);
  });

  test('a machine that could not be deleted is logged, hidden from the other checks and deleted next time', async (t) => {
    speedUpLimits(t);
    const logs = recordLogs(t);
    machineFields = { delete: neverAnswers };
    assert.deepEqual((await run()).tested, [{ region: 'iad1', ok: true }]);
    assert.equal(machines.size, 1);
    assert.ok(logs.some((line) => line.includes('Failed to delete a test space')));
    assert.deepEqual(await sandboxes.listRunningSandboxes(), []);

    const [left] = machines.values();
    left.delete = async () => machines.delete(left.name);
    const real = machine({ name: 'space-real', tags: { app: 'spaces' } });
    real.delete = async () => assert.fail('a real space was deleted');
    assert.deepEqual(await run(), { tested: [], leftovers: 1 });
    assert.deepEqual([...machines.keys()], ['space-real']);
  });

  test('a list that fails does not stop the tests', async () => {
    Sandbox.list = async () => {
      throw new Error('Bad gateway');
    };
    assert.deepEqual(await run(), { tested: [{ region: 'iad1', ok: true }], leftovers: 0 });
  });

  test('two runs at the same time make one machine', async () => {
    const { promise: held, resolve: release } = Promise.withResolvers();
    const works = Sandbox.create;
    Sandbox.create = async (options) => {
      await held;
      return works(options);
    };
    const first = run();
    while (Number((await api.pg('rate_limits').count('* as n').first()).n) === 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(await run(), { tested: [], leftovers: 0 });
    release(undefined);
    assert.equal((await first).tested.length, 1);
    assert.equal(created.length, 1);
  });

  test('nothing is tested while creation is paused, and nothing counts as down', async (t) => {
    process.env.SPACES_CREATION_PAUSED = 'true';
    t.after(() => delete process.env.SPACES_CREATION_PAUSED);
    await measured('start', 'bom1', false, 8);
    await measured('start', 'bom1', false, 3);
    await measured('test', 'bom1', false, 7);
    await measured('test', 'bom1', false, 2);
    assert.deepEqual(await run(), { tested: [], leftovers: 0 });
    assert.equal(created.length, 0);
    assert.deepEqual(await health(), { status: 200, body: { status: 'up' } });
  });

  test('two hours without a test or a success is down, however many starts fail', async () => {
    await measured('start', 'fra1', true, 121);
    await measured('start', 'fra1', false, 5);
    assert.deepEqual(await health(), { status: 503, body: { status: 'down', regions: [] } });
  });
});
