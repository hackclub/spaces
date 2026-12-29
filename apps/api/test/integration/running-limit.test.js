import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';

const MINUTE = 60 * 1000;

const ONE = 'You can only have one space running at a time.';
const ONE_AND_SLICK = 'You can only have one space running at a time, not counting Slick.';
const ONE_SLICK = 'You can only have one Slick space running at a time.';
const ALL_COUNT = 'With more than one Slick space, they all count towards your limit of 2 running spaces.';
const STOP_OTHER = 'Please stop your other space first.';
const STOP_SLICK = 'Please stop your other Slick space first.';
const STOP_ONE = 'Please stop one first.';

describe('how many spaces can run at once', { skip: needsDatabase }, () => {
  let api;
  let lifecycle;
  let request;
  let stop;
  /** @type {any} */
  let Sandbox;
  /** @type {any} */
  let Drive;
  let saved;
  let number = 0;
  const machines = new Map();

  const machine = (name) => {
    const sandbox = {
      name,
      status: 'running',
      runCommand: async () => finished(),
      writeFiles: async () => {},
      update: async () => {},
      stop: async () => ({}),
      delete: async () => machines.delete(name),
      domain: (port) => `https://${name}-${port}.example`,
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  /**
   * @param {string[]} types
   * @param {Record<string, any>} [fields]
   */
  const personWith = async (types, { max_running = 1, ...fields } = {}) => {
    const user = await api.createUser({ max_running, ...fields });
    const spaces = [];
    for (const type of types) spaces.push(await addSpace(user, type, { running: true }));
    return { user, spaces };
  };

  const addSpace = async (user, type, fields = {}) => {
    const sandbox_name = `space-running-${++number}`;
    machine(sandbox_name);
    const drive_name = type === 'code-server' ? null : sandbox_name;
    return api.createSpace(user, { type, sandbox_name, drive_name, ...fields });
  };

  const starts = async (user, type) => lifecycle.startSpace(user, (await addSpace(user, type)).id);

  const refused = (message, canStop) => (err) => {
    assert.equal(err.message, message);
    assert.equal(err.status, 409);
    assert.equal(err.code, 'running_limit');
    assert.deepEqual(
      [...err.data.can_stop].sort((a, b) => a - b),
      canStop.map(({ id }) => id),
    );
    return true;
  };

  const runningCount = async (user) => {
    const running = await api.pg('spaces').where({ user_id: user.id, running: true });
    return running.length;
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    ({ Drive } = await import('@vercel/drives'));
    saved = { create: Sandbox.create, get: Sandbox.get, getOrCreate: Drive.getOrCreate, driveGet: Drive.get };
    ({ request, stop } = await api.startApi());
  });

  beforeEach(() => {
    machines.clear();
    Sandbox.create = async ({ name }) => machine(name);
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return machines.get(name);
    };
    Drive.getOrCreate = async ({ name }) => ({ name, delete: async () => {} });
    Drive.get = Drive.getOrCreate;
  });

  after(async () => {
    if (saved) {
      Object.assign(Sandbox, { create: saved.create, get: saved.get });
      Object.assign(Drive, { getOrCreate: saved.getOrCreate, get: saved.driveGet });
    }
    await stop?.();
  });

  for (const [first, second] of [
    ['code-server', 'slick'],
    ['slick', 'code-server'],
  ]) {
    test(`with a limit of 1, ${second} starts next to ${first}`, async () => {
      const { user } = await personWith([first]);
      await starts(user, second);
      assert.equal(await runningCount(user), 2);
    });

    test(`with a limit of 1, ${second} can be created next to ${first}`, async () => {
      const { user } = await personWith([first]);
      await lifecycle.createSpace(user, second, 'robot-arm');
      assert.equal(await runningCount(user), 2);
    });
  }

  for (const { limit = 1, running, starting, message, canStop } of [
    { running: ['slick'], starting: 'slick', message: `${ONE_SLICK} ${STOP_SLICK}`, canStop: [0] },
    { running: ['code-server', 'slick'], starting: 'slick', message: `${ONE_SLICK} ${STOP_SLICK}`, canStop: [1] },
    { running: ['code-server', 'slick'], starting: 'kicad', message: `${ONE_AND_SLICK} ${STOP_OTHER}`, canStop: [0] },
    { running: ['code-server'], starting: 'kicad', message: `${ONE} ${STOP_OTHER}`, canStop: [0] },
    { running: ['kicad'], starting: 'kicad', message: `${ONE} ${STOP_OTHER}`, canStop: [0] },
    {
      running: ['code-server', 'kicad'],
      starting: 'blender',
      message: `${ONE} Please stop your other spaces first.`,
      canStop: [],
    },
    {
      limit: 2,
      running: ['code-server', 'kicad'],
      starting: 'blender',
      message: `You can only have 2 spaces running at a time. ${STOP_ONE}`,
      canStop: [0, 1],
    },
    {
      limit: 2,
      running: ['code-server', 'kicad', 'slick'],
      starting: 'blender',
      message: `You can only have 2 spaces running at a time, not counting Slick. ${STOP_ONE}`,
      canStop: [0, 1],
    },
    {
      limit: 2,
      running: ['code-server', 'slick'],
      starting: 'slick',
      message: `${ALL_COUNT} ${STOP_ONE}`,
      canStop: [0, 1],
    },
    {
      limit: 2,
      running: ['slick', 'slick'],
      starting: 'code-server',
      message: `${ALL_COUNT} ${STOP_ONE}`,
      canStop: [0, 1],
    },
    {
      limit: 2,
      running: ['code-server', 'kicad', 'slick'],
      starting: 'slick',
      message: `${ALL_COUNT} ${STOP_SLICK}`,
      canStop: [2],
    },
  ]) {
    test(`with a limit of ${limit}, ${starting} does not start next to ${running.join(' and ')}`, async () => {
      const { user, spaces } = await personWith(running, { max_running: limit });
      const expected = refused(
        message,
        canStop.map((index) => spaces[index]),
      );
      await assert.rejects(starts(user, starting), expected);
      await assert.rejects(lifecycle.createSpace(user, starting, 'robot-arm'), expected);
    });
  }

  test('with a limit of 2, two spaces and a Slick space, or two Slick spaces, can run', async () => {
    const three = await personWith(['code-server', 'kicad'], { max_running: 2 });
    await starts(three.user, 'slick');
    assert.equal(await runningCount(three.user), 3);

    const slicks = await personWith(['slick'], { max_running: 2 });
    await starts(slicks.user, 'slick');
    assert.equal(await runningCount(slicks.user), 2);
  });

  test('a limit of 0 also stops Slick', async () => {
    const { user } = await personWith([], { max_running: 0 });
    await assert.rejects(starts(user, 'slick'), {
      status: 409,
      code: null,
      message: "You can't start spaces right now.",
    });
  });

  test('a space that is still starting counts, and an abandoned start does not', async () => {
    const { user } = await personWith([]);
    const busy = await addSpace(user, 'slick', { reserved_at: new Date(), transition: 'starting' });
    await assert.rejects(starts(user, 'slick'), refused(`${ONE_SLICK} ${STOP_SLICK}`, [busy]));
    await api
      .pg('spaces')
      .where('id', busy.id)
      .update({ reserved_at: new Date(Date.now() - 20 * MINUTE) });
    await starts(user, 'slick');
  });

  test('starting many at the same moment lets one space and one Slick space through', async () => {
    const { user } = await personWith([]);
    const spaces = [];
    for (const type of ['slick', 'code-server', 'slick', 'kicad']) spaces.push(await addSpace(user, type));
    const results = await Promise.allSettled(spaces.map(({ id }) => lifecycle.startSpace(user, id)));
    const started = spaces
      .filter((_, index) => results[index].status === 'fulfilled')
      .map(({ type }) => type === 'slick');
    assert.deepEqual(started.sort(), [false, true]);
  });

  test('Slick still counts towards the number of spaces and the storage', async () => {
    const full = await personWith(['slick'], { max_spaces: 1 });
    await assert.rejects(lifecycle.createSpace(full.user, 'slick', 'one-more'), { status: 403, code: 'space_limit' });

    const stored = await personWith([], { max_storage_gb: 1 });
    await addSpace(stored.user, 'slick', { stored_bytes: 2 * 1024 ** 3 });
    await assert.rejects(lifecycle.createSpace(stored.user, 'slick', 'one-more'), { status: 403 });
  });

  test('the answer says which spaces to stop', async () => {
    const { user, spaces } = await personWith(['code-server', 'slick']);
    const { status, body } = await request('POST', '/spaces', {
      cookie: await api.signIn(user),
      body: { type: 'kicad', name: 'board' },
    });
    assert.equal(status, 409);
    assert.equal(body.reason, 'running_limit');
    assert.deepEqual(body.can_stop, [spaces[0].id]);
  });
});
