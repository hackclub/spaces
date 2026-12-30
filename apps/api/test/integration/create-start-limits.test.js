import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';
import { neverAnswers, recordLogs, speedUpLimits } from '../support/limits.js';

const MINUTE = 60 * 1000;
const CREATE_TOO_LONG = /Creating your space took too long/;
const START_TOO_LONG = /Starting your space took too long/;

describe('creating and starting when Vercel does not answer', { skip: needsDatabase }, () => {
  let api;
  let lifecycle;
  let request;
  let stop;
  /** @type {any} */
  let Sandbox;
  /** @type {any} */
  let Drive;
  let saved;
  let user;
  const machines = new Map();
  const drives = new Map();
  const events = [];

  const notFound = () => Object.assign(new Error('Not found'), { response: { status: 404 } });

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
      runCommand: async () => finished(),
      writeFiles: async () => {},
      update: async () => {},
      stop: async () => {
        events.push('stop');
        sandbox.status = 'stopped';
        return {};
      },
      delete: async () => {
        events.push('delete');
        machines.delete(name);
      },
      domain: (port) => `https://${name}-${port}.example`,
      ...fields,
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  const drive = (name) => {
    const made = {
      name,
      delete: async () => {
        events.push('delete drive');
        drives.delete(name);
      },
    };
    drives.set(name, made);
    return made;
  };

  const create = (type = 'code-server') => lifecycle.createSpace(user, type, 'robot-arm');
  const rows = () => api.pg('spaces').where('user_id', user.id).orderBy('id');
  const spaceRow = (space) => api.pg('spaces').where('id', space.id).first();
  const age = (minutes) => api.pg('spaces').update({ created_at: new Date(Date.now() - minutes * MINUTE) });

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
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    ({ Drive } = await import('@vercel/drives'));
    saved = {
      create: Sandbox.create,
      get: Sandbox.get,
      list: Sandbox.list,
      getOrCreate: Drive.getOrCreate,
      driveGet: Drive.get,
    };
    ({ request, stop } = await api.startApi());
  });

  beforeEach(async () => {
    machines.clear();
    drives.clear();
    events.length = 0;
    Sandbox.create = async ({ name }) => {
      events.push('create');
      return machine(name);
    };
    Sandbox.get = async ({ name, resume }) => {
      if (resume) events.push('wake');
      if (!machines.has(name)) throw notFound();
      const sandbox = machines.get(name);
      if (resume) sandbox.status = 'running';
      return sandbox;
    };
    Sandbox.list = async () => ({
      async *[Symbol.asyncIterator]() {
        yield* machines.values();
      },
    });
    Drive.getOrCreate = async ({ name }) => drives.get(name) ?? drive(name);
    Drive.get = async ({ name }) => {
      if (!drives.has(name)) throw notFound();
      return drives.get(name);
    };
    await api.pg('spaces').del();
    user = await api.createUser();
  });

  after(async () => {
    if (saved) {
      Object.assign(Sandbox, { create: saved.create, get: saved.get, list: saved.list });
      Object.assign(Drive, { getOrCreate: saved.getOrCreate, get: saved.driveGet });
    }
    await stop?.();
  });

  test('a create and a start that go well ask for one machine and one wake', async () => {
    const { spaceId } = await create();
    assert.deepEqual(events, ['create']);
    const [space] = await rows();
    assert.equal(space.id, spaceId);
    assert.equal(space.running, true);
    assert.equal(space.creating, false);

    await lifecycle.stopSpace(user, spaceId);
    events.length = 0;
    await lifecycle.startSpace(user, spaceId);
    assert.deepEqual(events, ['wake']);
    assert.equal((await spaceRow(space)).running, true);
  });

  test('a create and a start each record how long their steps took', async () => {
    await api.pg('space_measurements').del();
    const { spaceId } = await create();
    await lifecycle.stopSpace(user, spaceId);
    await lifecycle.startSpace(user, spaceId);

    const measured = await api.pg('space_measurements').orderBy('id').select('kind', 'ok', 'steps', 'value_ms');
    assert.deepEqual(
      measured.map(({ kind, ok }) => ({ kind, ok })),
      [
        { kind: 'create', ok: true },
        { kind: 'start', ok: true },
      ],
    );
    const [made, started] = measured.map(({ steps }) => Object.keys(steps));
    for (const step of ['install editor', 'create folder', 'wait for app', 'send one command (average)']) {
      assert.ok(made.includes(step), `${step} is missing from ${made}`);
    }
    for (const step of ['start app', 'wait for app', 'sign in to GitHub', 'send one command (average)']) {
      assert.ok(started.includes(step), `${step} is missing from ${started}`);
    }
    for (const { steps, value_ms: total } of measured) {
      assert.ok(Object.values(steps).every((ms) => Number.isInteger(ms) && ms >= 0 && ms <= total + 5));
    }
  });

  test('a create without an answer that did make a machine removes it and makes the space on the second try', async (t) => {
    speedUpLimits(t);
    const works = Sandbox.create;
    let tries = 0;
    Sandbox.create = async (options) => {
      tries++;
      const made = await works(options);
      return tries === 1 ? neverAnswers(options) : made;
    };

    const { sandboxName } = await create();

    assert.deepEqual(events, ['create', 'delete', 'create']);
    assert.deepEqual([...machines.keys()], [sandboxName]);
    assert.equal((await rows())[0].running, true);
  });

  test('a create that never gets an answer ends with a clear error and leaves no machine', async (t) => {
    speedUpLimits(t);
    const works = Sandbox.create;
    Sandbox.create = async (options) => {
      await works(options);
      return neverAnswers(options);
    };

    await assert.rejects(create(), { status: 503, message: CREATE_TOO_LONG });

    assert.equal(machines.size, 0);
    assert.equal(events.filter((event) => event === 'create').length, 2);
    const measured = await api.pg('space_measurements').where({ kind: 'create', ok: false });
    assert.equal(measured.length, 1);
  });

  test('a machine that turns up after its create was given up on is switched off, then removed', async (t) => {
    speedUpLimits(t);
    Sandbox.create = neverAnswers;
    await assert.rejects(create(), { status: 503 });
    const [kept] = await rows();
    assert.equal(kept.creating, true);
    assert.equal(kept.running, false);
    assert.equal(kept.reserved_at, null);

    const late = machine(kept.sandbox_name);
    const first = await sweep();
    assert.equal(first.hiddenMachines.stopped, 1);
    assert.equal(late.status, 'stopped');
    assert.equal((await rows()).length, 1);

    await age(16);
    assert.deepEqual((await sweep()).unfinishedSpaces, { removed: 1, failed: 0 });
    assert.equal(machines.size, 0);
    assert.equal((await rows()).length, 0);
  });

  test('a space given up on does not count against any limit', async (t) => {
    speedUpLimits(t);
    await api.pg('users').where('id', user.id).update({ max_spaces: 1, max_running: 1 });
    Object.assign(user, { max_spaces: 1, max_running: 1 });
    const works = Sandbox.create;
    Sandbox.create = neverAnswers;
    await assert.rejects(create(), { status: 503 });
    const limits = await request('GET', '/users/limits', { cookie: await api.signIn(user) });
    assert.equal(limits.body.data.spaces, 0);

    Sandbox.create = works;
    await create();
    await assert.rejects(create(), { code: 'space_limit' });
  });

  test('a command that never answers while creating removes the machine and its Drive', async (t) => {
    speedUpLimits(t);
    Sandbox.create = async ({ name }) => machine(name, { runCommand: neverAnswers });

    await assert.rejects(create('intellij'), { status: 503, message: CREATE_TOO_LONG });

    assert.deepEqual(events, ['delete', 'delete drive']);
    assert.equal(machines.size, 0);
    assert.equal(drives.size, 0);
  });

  test('a create whose clean-up gets no answer is finished by the next checks', async (t) => {
    speedUpLimits(t);
    const logs = recordLogs(t);
    Sandbox.create = async ({ name }) => machine(name, { runCommand: neverAnswers, delete: neverAnswers });

    await assert.rejects(create('intellij'), { status: 503, message: CREATE_TOO_LONG });

    assert.ok(logs.some((line) => line.includes('Failed to clean up')));
    const [kept] = await rows();
    assert.equal(kept.reserved_at, null);
    assert.equal(drives.size, 1);

    await age(16);
    assert.deepEqual((await sweep()).unfinishedSpaces, { removed: 0, failed: 1 });
    assert.equal((await rows()).length, 1);
    assert.equal(machines.get(kept.sandbox_name).status, 'stopped');

    machine(kept.sandbox_name, { status: 'stopped' });
    assert.deepEqual((await sweep()).unfinishedSpaces, { removed: 1, failed: 0 });
    assert.equal(machines.size + drives.size, 0);
    assert.equal((await rows()).length, 0);
  });

  test('a lookup without an answer is not taken for a machine that is gone', async (t) => {
    speedUpLimits(t);
    Sandbox.create = async ({ name }) => {
      machine(name);
      throw new Error('Bad gateway');
    };
    const works = Sandbox.get;
    Sandbox.get = neverAnswers;
    await assert.rejects(create(), { message: 'Failed to create space' });
    assert.equal(machines.size, 1);
    assert.equal((await rows()).length, 1);

    Sandbox.get = works;
    await age(16);
    assert.equal((await sweep()).unfinishedSpaces.removed, 1);
    assert.equal(machines.size, 0);
  });

  test('a create that fails for another reason still removes everything at once', async () => {
    Sandbox.create = async ({ name }) => {
      machine(name);
      throw new Error('Bad gateway');
    };
    await assert.rejects(create(), { message: 'Failed to create space' });
    assert.equal(machines.size, 0);
    assert.equal((await rows()).length, 0);
  });

  test('a space that is still being created is left alone by the check', async () => {
    await api.createSpace(user, { creating: true, reserved_at: new Date(), transition: 'creating' });
    await age(16);
    assert.deepEqual((await sweep()).unfinishedSpaces, { removed: 0, failed: 0 });
    assert.equal((await rows()).length, 1);
  });

  const stoppedSpace = async (fields = {}, machineFields = {}) => {
    const space = await api.createSpace(user, fields);
    return { space, sandbox: machine(space.sandbox_name, { status: 'stopped', ...machineFields }) };
  };

  test('waking a machine is tried once more when it gets no answer', async (t) => {
    speedUpLimits(t);
    const { space } = await stoppedSpace();
    const works = Sandbox.get;
    let wakes = 0;
    Sandbox.get = (options) => {
      if (options.resume && ++wakes === 1) return neverAnswers(options);
      return works(options);
    };

    await lifecycle.startSpace(user, space.id);

    assert.equal(wakes, 2);
    assert.equal((await spaceRow(space)).running, true);
  });

  test('a start that never wakes its machine ends with a clear error, and the space can be started again', async (t) => {
    speedUpLimits(t);
    const { space } = await stoppedSpace();
    const works = Sandbox.get;
    Sandbox.get = (options) => (options.resume ? neverAnswers(options) : works(options));

    await assert.rejects(lifecycle.startSpace(user, space.id), { status: 503, message: START_TOO_LONG });

    const row = await spaceRow(space);
    assert.equal(row.running, false);
    assert.equal(row.reserved_at, null);
    assert.equal(row.transition, null);

    Sandbox.get = works;
    await lifecycle.startSpace(user, space.id);
    assert.equal((await spaceRow(space)).running, true);
  });

  test('a command that never answers while starting switches the machine off', async (t) => {
    speedUpLimits(t);
    const { space, sandbox } = await stoppedSpace({}, { runCommand: neverAnswers });

    await assert.rejects(lifecycle.startSpace(user, space.id), { status: 503, message: START_TOO_LONG });

    assert.equal(sandbox.status, 'stopped');
    assert.ok(events.includes('stop'));
    assert.equal((await spaceRow(space)).reserved_at, null);
  });

  test('a start whose clean-up gets no answer is marked stopped, and the next check switches the machine off', async (t) => {
    speedUpLimits(t);
    const { space, sandbox } = await stoppedSpace(
      { running: true, started_at: new Date() },
      { runCommand: neverAnswers },
    );
    await api.pg('space_runs').insert({ space_id: space.id, user_id: user.id, type: space.type });
    const { stop: works } = sandbox;
    sandbox.stop = neverAnswers;

    await assert.rejects(lifecycle.startSpace(user, space.id), { status: 503, message: START_TOO_LONG });

    const row = await spaceRow(space);
    assert.equal(row.running, false);
    assert.equal(row.reserved_at, null);
    assert.ok((await api.pg('space_runs').where('space_id', space.id).first()).stopped_at);

    sandbox.stop = works;
    sandbox.runCommand = async () => finished({ exitCode: 1 });
    assert.equal((await sweep()).hiddenMachines.stopped, 1);
    assert.equal(sandbox.status, 'stopped');
  });

  test('many slow answers together still end before the function does', async (t) => {
    const limits = speedUpLimits(t);
    const slow = () => new Promise((resolve) => setTimeout(() => resolve(finished()), 200));
    const { space } = await stoppedSpace({}, { runCommand: slow, update: slow });
    Sandbox.get = (
      (works) => (options) =>
        new Promise((resolve) => setTimeout(() => resolve(works(options)), options.resume ? 200 : 0))
    )(Sandbox.get);
    const startedAt = Date.now();

    await assert.rejects(lifecycle.startSpace(user, space.id), { status: 503, message: START_TOO_LONG });

    assert.ok(Date.now() - startedAt < 4000);
    assert.ok(limits.includes(220000));
  });
});
