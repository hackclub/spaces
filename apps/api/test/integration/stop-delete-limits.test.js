import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';
import { neverAnswers, speedUpLimits, stopsHalfway } from '../support/limits.js';

const STOP_TOO_LONG = { status: 503, message: /taking too long to stop/ };
const DELETE_TOO_LONG = { status: 503, message: /taking too long to delete, so it's still here/ };

describe('stopping and deleting when Vercel does not answer', { skip: needsDatabase }, () => {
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

  const notFound = () => Object.assign(new Error('Not found'), { response: { status: 404 } });

  const machine = (name, fields) => {
    /** @type {any} */
    const sandbox = {
      name,
      status: 'running',
      tags: { app: 'spaces' },
      activeCpuDurationMs: 7000,
      runCommand: async () => finished({ stdout: '4096\n' }),
      stop: async () => {
        sandbox.status = 'stopped';
        return { activeCpuDurationMs: 7000, snapshot: { sizeBytes: 2048 } };
      },
      delete: async () => machines.delete(name),
      ...fields,
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  const drive = (name, fields) => {
    const made = { name, delete: async () => drives.delete(name), ...fields };
    drives.set(name, made);
    return made;
  };

  /**
   * @param {any} [fields]
   * @param {any} [machineFields]
   */
  const runningSpace = async (fields = {}, machineFields = {}) => {
    const space = await api.createSpace(user, { running: true, started_at: new Date(), ...fields });
    await api.pg('space_runs').insert({ space_id: space.id, user_id: user.id, type: space.type });
    return { space, sandbox: machine(space.sandbox_name, machineFields) };
  };

  const spaceRow = (space) => api.pg('spaces').where('id', space.id).first();
  const runOf = (space) => api.pg('space_runs').where('space_id', space.id).first();
  const listed = async () => {
    const { body } = await request('GET', '/spaces', { cookie: await api.signIn(user) });
    return body.data.spaces.map((space) => space.id);
  };

  const assertStillThere = async (space) => {
    const row = await spaceRow(space);
    assert.equal(row.running, true);
    assert.equal(row.reserved_at, null);
    assert.equal(row.transition, null);
    assert.equal((await runOf(space)).stopped_at, null);
    assert.deepEqual(await listed(), [space.id]);
  };

  const assertGone = async (space) => {
    assert.equal(await spaceRow(space), undefined);
    assert.equal(machines.size + drives.size, 0);
    assert.ok((await runOf(space)).stopped_at);
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    ({ Drive } = await import('@vercel/drives'));
    saved = { get: Sandbox.get, list: Sandbox.list, driveGet: Drive.get };
    ({ request, stop } = await api.startApi());
  });

  beforeEach(async () => {
    machines.clear();
    drives.clear();
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw notFound();
      return machines.get(name);
    };
    Sandbox.list = async () => ({
      async *[Symbol.asyncIterator]() {
        yield* machines.values();
      },
    });
    Drive.get = async ({ name }) => {
      if (!drives.has(name)) throw notFound();
      return drives.get(name);
    };
    await api.pg('spaces').del();
    user = await api.createUser();
  });

  after(async () => {
    if (saved) {
      Object.assign(Sandbox, { get: saved.get, list: saved.list });
      Drive.get = saved.driveGet;
    }
    await stop?.();
  });

  for (const [how, answer] of [
    ['never answers', neverAnswers],
    ['stops answering halfway', stopsHalfway],
  ]) {
    test(`a stop that ${how} ends with a clear error, keeps the space running and can be tried again`, async (t) => {
      const limits = speedUpLimits(t);
      const { space, sandbox } = await runningSpace();
      const works = sandbox.stop;
      sandbox.stop = answer;

      await assert.rejects(lifecycle.stopSpace(user, space.id), STOP_TOO_LONG);
      assert.ok(limits.includes(120000));
      await assertStillThere(space);

      sandbox.stop = works;
      await lifecycle.stopSpace(user, space.id);
      const row = await spaceRow(space);
      assert.equal(row.running, false);
      assert.equal(Number(row.stored_bytes), 2048);
      assert.ok((await runOf(space)).stopped_at);
    });

    test(`a delete that ${how} keeps the space until it can be tried again`, async (t) => {
      speedUpLimits(t);
      const { space, sandbox } = await runningSpace();
      const works = sandbox.delete;
      sandbox.delete = answer;

      await assert.rejects(lifecycle.deleteSpace(user, space.id), DELETE_TOO_LONG);
      await assertStillThere(space);

      sandbox.delete = works;
      await lifecycle.deleteSpace(user, space.id);
      await assertGone(space);
    });

    test(`a delete whose storage disk ${how} keeps the space, and the next try finishes it`, async (t) => {
      speedUpLimits(t);
      const { space } = await runningSpace({ type: 'intellij', drive_name: 'space-with-disk' });
      const disk = drive('space-with-disk');
      const works = disk.delete;
      disk.delete = answer;

      await assert.rejects(lifecycle.deleteSpace(user, space.id), DELETE_TOO_LONG);
      assert.equal(machines.size, 0);
      assert.equal(drives.size, 1);
      await assertStillThere(space);

      disk.delete = works;
      await lifecycle.deleteSpace(user, space.id);
      await assertGone(space);
    });
  }

  test('a lookup without an answer is not taken for a machine that is gone', async (t) => {
    speedUpLimits(t);
    const { space } = await runningSpace();
    Sandbox.get = neverAnswers;

    await assert.rejects(lifecycle.stopSpace(user, space.id), STOP_TOO_LONG);
    await assert.rejects(lifecycle.deleteSpace(user, space.id), DELETE_TOO_LONG);

    await assertStillThere(space);
  });

  test('a machine that stopped after its stop was given up on is not stopped twice', async (t) => {
    speedUpLimits(t);
    const { space, sandbox } = await runningSpace({ stored_bytes: 1024 });
    sandbox.stop = neverAnswers;
    await assert.rejects(lifecycle.stopSpace(user, space.id), STOP_TOO_LONG);

    sandbox.status = 'stopped';
    sandbox.stop = async () => assert.fail('the machine was already stopped');
    await lifecycle.stopSpace(user, space.id);

    const row = await spaceRow(space);
    assert.equal(row.running, false);
    assert.equal(Number(row.stored_bytes), 1024);
    assert.equal(Number((await runOf(space)).cpu_ms), 7000);
  });

  test('a delete that went through after it was given up on can be finished', async (t) => {
    speedUpLimits(t);
    const { space, sandbox } = await runningSpace();
    sandbox.delete = async (options) => {
      machines.delete(sandbox.name);
      return neverAnswers(options);
    };
    await assert.rejects(lifecycle.deleteSpace(user, space.id), DELETE_TOO_LONG);
    await assertStillThere(space);

    await lifecycle.deleteSpace(user, space.id);
    await assertGone(space);
  });

  test('a delete that fails for another reason keeps the space too', async () => {
    const { space, sandbox } = await runningSpace();
    sandbox.delete = async () => {
      throw new Error('Bad gateway');
    };
    await assert.rejects(lifecycle.deleteSpace(user, space.id), { message: 'Failed to delete space' });
    await assertStillThere(space);
  });

  test('staff get the same limits, and an account keeps a space that could not be deleted', async (t) => {
    speedUpLimits(t);
    const { space, sandbox } = await runningSpace();
    sandbox.stop = neverAnswers;
    sandbox.delete = neverAnswers;
    await assert.rejects(lifecycle.adminStopSpace(space.id), STOP_TOO_LONG);

    const admin = await api.createUser({ is_superadmin: true });
    const removal = await request('DELETE', `/admin/users/${user.id}`, { cookie: await api.signIn(admin) });

    assert.equal(removal.status, 502);
    assert.ok(await api.pg('users').where('id', user.id).first());
    await assertStillThere(space);
  });
});
