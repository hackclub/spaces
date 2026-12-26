import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const GB = 1024 ** 3;

describe('machines left running', { skip: needsDatabase }, () => {
  let api;
  let lifecycle;
  let request;
  let stop;
  /** @type {any} */
  let Sandbox;
  let saved;
  let listed;
  let listOptions;
  const machines = new Map();

  /**
   * @param {string} name
   * @param {any} [options]
   */
  const machine = (name, { minutesAgo = 60, activity = null, ...fields } = {}) => {
    /** @type {any} */
    const sandbox = {
      name,
      status: 'running',
      tags: { app: 'spaces' },
      statusUpdatedAt: Date.now() - minutesAgo * MINUTE,
      stops: 0,
      runCommand: async () =>
        activity
          ? finished({ stdout: JSON.stringify(activity) })
          : finished({ exitCode: 1, stderr: 'the editor is broken' }),
      stop: async () => {
        sandbox.stops++;
        sandbox.status = 'stopped';
        return { snapshot: { id: 'snap-1', sizeBytes: 2 * GB } };
      },
      ...fields,
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  const spaceRow = (space) => api.pg('spaces').where('id', space.id).first();

  const sweep = async () => {
    const { status, body } = await request('GET', '/cron/auto-stop', {
      headers: { authorization: 'Bearer test-cron-secret' },
    });
    assert.equal(status, 200);
    return body.data.hiddenMachines;
  };

  const staffAction = (staff, space, action, minutesAgo) =>
    api.pg('admin_actions').insert({
      actor_id: staff.id,
      actor_email: staff.email,
      action,
      target_space_id: space.id,
      created_at: new Date(Date.now() - minutesAgo * MINUTE),
    });

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    saved = { get: Sandbox.get, list: Sandbox.list };
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return machines.get(name);
    };
    Sandbox.list = async (options) => {
      listOptions = options;
      listed = 0;
      return {
        async *[Symbol.asyncIterator]() {
          for (const sandbox of [...machines.values()].sort((a, b) => b.statusUpdatedAt - a.statusUpdatedAt)) {
            listed++;
            yield sandbox;
          }
        },
      };
    };
    ({ request, stop } = await api.startApi());
  });

  beforeEach(async () => {
    machines.clear();
    await api.pg('spaces').del();
  });

  after(async () => {
    if (saved) Object.assign(Sandbox, saved);
    await stop?.();
  });

  test('a space that fails to start has its machine switched off', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user);
    const sandbox = machine(space.sandbox_name);

    await assert.rejects(lifecycle.startSpace(user, space.id), { message: 'Failed to start space' });

    assert.equal(sandbox.stops, 1);
    const row = await spaceRow(space);
    assert.equal(row.running, false);
    assert.equal(row.reserved_at, null);
    assert.equal(Number(row.stored_bytes), 2 * GB);
  });

  test('a running space that fails to start again is marked stopped, and its run ends', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user, { running: true, started_at: new Date() });
    await api.pg('space_runs').insert({ space_id: space.id, user_id: user.id, type: space.type });
    machine(space.sandbox_name);

    await assert.rejects(lifecycle.startSpace(user, space.id));

    assert.equal((await spaceRow(space)).running, false);
    const run = await api.pg('space_runs').where('space_id', space.id).first();
    assert.ok(run.stopped_at);
    assert.equal(run.stop_reason, 'start-failed');
  });

  test('a start refused because the space is busy leaves its machine alone', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user, { reserved_at: new Date(), transition: 'starting' });
    const sandbox = machine(space.sandbox_name);

    await assert.rejects(lifecycle.startSpace(user, space.id), { code: 'space_busy' });

    assert.equal(sandbox.stops, 0);
    assert.ok((await spaceRow(space)).reserved_at);
  });

  test('a machine that would not stop after a failed start is switched off by the next check', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user);
    const sandbox = machine(space.sandbox_name);
    const { stop: works } = sandbox;
    sandbox.stop = async () => {
      throw new Error('Vercel is having a moment');
    };
    await assert.rejects(lifecycle.startSpace(user, space.id), { message: 'Failed to start space' });
    assert.equal((await spaceRow(space)).reserved_at, null);

    sandbox.stop = works;
    assert.deepEqual(await sweep(), { stopped: 1, staff: 0, unknown: 0, failed: 0 });
    assert.equal(sandbox.status, 'stopped');
    assert.equal((await spaceRow(space)).reserved_at, null);
  });

  const lockAs = async (space) => {
    const staff = await api.createUser();
    await api.giveRole(staff, await api.createRole({ permissions: ['moderation.lock', 'users.stop_spaces'] }));
    return request('POST', `/admin/moderation/spaces/${space.id}/lock`, {
      cookie: await api.signIn(staff),
      body: { reason: 'Testing' },
    });
  };

  const adminActions = (space, action) =>
    api.pg('admin_actions').where({ target_space_id: space.id, action }).orderBy('id');

  test('locking a space whose machine will not stop still locks it, and the next check switches it off', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user, {
      running: true,
      started_at: new Date(),
      access_url: 'https://a.example',
    });
    const sandbox = machine(space.sandbox_name);
    const { stop: works } = sandbox;
    sandbox.stop = async () => {
      throw new Error('Vercel is having a moment');
    };

    assert.equal((await lockAs(space)).status, 200);

    const locked = await spaceRow(space);
    assert.ok(locked.locked_at);
    assert.equal(locked.running, false);
    assert.equal(locked.access_url, null);
    const [entry] = await adminActions(space, 'space.lock');
    assert.equal(entry.details.machine_off, false);

    sandbox.stop = works;
    assert.equal((await sweep()).stopped, 1);
    assert.equal(sandbox.status, 'stopped');
  });

  test('a space locked while it is starting does not come up', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user);
    const sandbox = machine(space.sandbox_name, {
      domain: () => 'https://a.example',
      update: async () => {},
      writeFiles: async () => {},
    });
    let locking = null;
    sandbox.runCommand = async () => {
      sandbox.status = 'running';
      locking ??= lockAs(space);
      await locking;
      return finished();
    };

    await assert.rejects(lifecycle.startSpace(user, space.id), { status: 403, code: 'space_locked' });

    const row = await spaceRow(space);
    assert.ok(row.locked_at);
    assert.equal(row.running, false);
    assert.equal(row.access_url, null);
    assert.equal(row.reserved_at, null);
    assert.equal(sandbox.status, 'stopped');
    assert.equal(await api.pg('space_runs').where('space_id', space.id).first(), undefined);
  });

  test('stopping a stopped space whose machine is still on switches it off and logs it', async () => {
    const user = await api.createUser();
    const staff = await api.createUser();
    await api.giveRole(staff, await api.createRole({ permissions: ['users.stop_spaces'] }));
    const cookie = await api.signIn(staff);
    const space = await api.createSpace(user);
    const sandbox = machine(space.sandbox_name);
    const stopIt = async () =>
      (await request('POST', `/admin/moderation/spaces/${space.id}/stop`, { cookie, body: { reason: 'Testing' } }))
        .body;

    assert.equal((await stopIt()).message, 'Space stopped');
    assert.equal(sandbox.stops, 1);
    assert.equal((await stopIt()).message, 'The space was not running');
    assert.equal(sandbox.stops, 1);

    const entries = await adminActions(space, 'space.stop');
    assert.equal(entries.length, 1);
    assert.equal(entries[0].details.was_running, false);
    assert.equal(entries[0].reason, 'Testing');
  });

  test('the check leaves running and busy spaces alone, and never stops a machine it does not know', async () => {
    const user = await api.createUser();
    const running = await api.createSpace(user, { sandbox_name: 'is-running', running: true, started_at: new Date() });
    const busy = await api.createSpace(user, {
      sandbox_name: 'is-starting',
      reserved_at: new Date(),
      transition: 'starting',
    });
    const now = Date.now();
    const inUse = { startedAt: now, lastInput: now, lastBusy: now };
    const left = [
      machine(running.sandbox_name, { activity: inUse }),
      machine(busy.sandbox_name),
      machine('no-space'),
      machine('no-space-yet', { minutesAgo: 2 }),
      machine('another-project', { tags: { app: 'something-else' } }),
    ];

    assert.deepEqual(await sweep(), { stopped: 0, staff: 0, unknown: 1, failed: 0 });
    assert.ok(left.every((sandbox) => sandbox.stops === 0));
  });

  test('the check reads the newest machines first and stops at ones too old to be running', async () => {
    machine('recent', { status: 'stopped', minutesAgo: 5 });
    machine('old', { status: 'stopped', minutesAgo: (12 * HOUR) / MINUTE });
    machine('older', { status: 'stopped', minutesAgo: (24 * HOUR) / MINUTE });

    await sweep();

    assert.equal(listed, 2);
    assert.equal(listOptions.sortBy, 'statusUpdatedAt');
    assert.equal(listOptions.sortOrder, 'desc');
    assert.equal(listOptions.tags, undefined);
  });

  test('a running space that stopped reporting is stopped, and one that missed a few reports is not', async () => {
    const user = await api.createUser();
    const minutesAgo = (minutes) => new Date(Date.now() - minutes * MINUTE);
    const running = { running: true, started_at: minutesAgo(120) };
    const silent = await api.createSpace(user, {
      ...running,
      sandbox_name: 'silent',
      last_active_at: minutesAgo(50),
    });
    const missed = await api.createSpace(user, {
      ...running,
      sandbox_name: 'missed-a-few',
      last_active_at: minutesAgo(20),
    });
    await api.pg('space_runs').insert({ space_id: silent.id, user_id: user.id, type: silent.type });
    machine('silent');
    machine('missed-a-few');

    await sweep();

    assert.equal((await spaceRow(silent)).running, false);
    assert.equal(machines.get('silent').stops, 1);
    assert.equal((await api.pg('space_runs').where('space_id', silent.id).first()).stop_reason, 'no-report');
    assert.equal((await spaceRow(missed)).running, true);
    assert.equal(machines.get('missed-a-few').stops, 0);
  });

  test('a machine staff opened stays on while they use it, and goes off once it is idle or released', async () => {
    const user = await api.createUser();
    const staff = await api.createUser();
    const now = Date.now();
    const usedMinutesAgo = (minutes) => ({ startedAt: 1, lastInput: now - minutes * MINUTE, lastBusy: 0 });
    const spaces = {};
    for (const name of ['just-opened', 'in-use', 'idle', 'released', 'locked-since']) {
      spaces[name] = await api.createSpace(user, { sandbox_name: name });
    }
    await staffAction(staff, spaces['just-opened'], 'space.full_access', 3);
    await staffAction(staff, spaces['in-use'], 'space.full_access', 90);
    await staffAction(staff, spaces.idle, 'space.full_access', 90);
    await staffAction(staff, spaces.released, 'space.browse', 3);
    await staffAction(staff, spaces.released, 'space.release', 2);
    await staffAction(staff, spaces['locked-since'], 'space.browse', 3);
    await staffAction(staff, spaces['locked-since'], 'space.lock', 2);
    machine('just-opened', { activity: usedMinutesAgo(200) });
    machine('in-use', { activity: usedMinutesAgo(4) });
    machine('idle', { activity: usedMinutesAgo(40) });
    machine('released', { activity: usedMinutesAgo(1) });
    machine('locked-since', { activity: usedMinutesAgo(1) });

    assert.deepEqual(await sweep(), { stopped: 3, staff: 2, unknown: 0, failed: 0 });
    assert.deepEqual(
      [...machines.values()].filter((sandbox) => sandbox.stops > 0).map((sandbox) => sandbox.name),
      ['idle', 'released', 'locked-since'],
    );
  });
});
