import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';
import { finished } from '../support/commands.js';

const GB = 1024 ** 3;

describe('storage limit', { skip: needsDatabase }, () => {
  let api;
  let lifecycle;
  let storage;
  let request;
  let stop;
  /** @type {any} */
  let Sandbox;
  /** @type {any} */
  let Snapshot;
  let saved;
  const machines = new Map();

  const machine = (name, fields = {}) => {
    /** @type {any} */
    const sandbox = { name, status: 'running', scripts: [], stop: async () => ({}), ...fields };
    sandbox.runCommand = async (command) => {
      sandbox.scripts.push(command.args.at(-1));
      return finished({ exitCode: fields.exitCode, stdout: fields.used });
    };
    machines.set(name, sandbox);
    return sandbox;
  };

  const storedBytes = async ({ id }) => {
    const { stored_bytes: bytes } = await api.pg('spaces').where({ id }).first('stored_bytes');
    return bytes === null ? null : Number(bytes);
  };

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    storage = await import('../../src/modules/spaces/storage.service.js');
    ({ Sandbox, Snapshot } = await import('@vercel/sandbox'));
    saved = { get: Sandbox.get, list: Sandbox.list, snapshots: Snapshot.list };
    Sandbox.get = async ({ name }) => {
      if (!machines.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return machines.get(name);
    };
    ({ request, stop } = await api.startApi());
  });

  beforeEach(() => machines.clear());

  after(async () => {
    if (saved) {
      Object.assign(Sandbox, { get: saved.get, list: saved.list });
      Snapshot.list = saved.snapshots;
    }
    await stop?.();
  });

  test('stopping a space records the size of its saved machine', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user, { running: true, started_at: new Date() });
    machine(space.sandbox_name, { stop: async () => ({ snapshot: { id: 'snap-1', sizeBytes: 2 * GB } }) });

    await lifecycle.stopSpace(user, space.id);

    assert.equal(await storedBytes(space), 2 * GB);
  });

  test('stopping a space with a drive records how full the drive is', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user, {
      type: 'kicad',
      drive_name: 'space-drive',
      running: true,
      started_at: new Date(),
    });
    const { scripts } = machine(space.sandbox_name, { used: ' 5242880\n' });

    await lifecycle.stopSpace(user, space.id);

    assert.match(scripts[0], /^df .*\/config/);
    assert.equal(await storedBytes(space), 5242880);
  });

  test('a space still stops, and keeps its last size, when its drive cannot be measured', async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user, {
      type: 'kicad',
      drive_name: 'space-drive',
      stored_bytes: 1000,
      running: true,
      started_at: new Date(),
    });
    machine(space.sandbox_name, { exitCode: 1 });

    await lifecycle.stopSpace(user, space.id);

    assert.equal((await api.pg('spaces').where('id', space.id).first()).running, false);
    assert.equal(await storedBytes(space), 1000);
  });

  test('locking a space works, and keeps its last size, when its drive reports an impossible one', async () => {
    const { lockSpace } = await import('../../src/modules/moderation/moderation.service.js');
    const user = await api.createUser();

    for (const used of ['99999999999999999999\n', `${11 * GB}\n`]) {
      const space = await api.createSpace(user, {
        type: 'kicad',
        sandbox_name: `space-odd-${used.length}`,
        drive_name: 'space-drive',
        stored_bytes: 1000,
        running: true,
        started_at: new Date(),
      });
      machine(space.sandbox_name, { used });

      await lockSpace(space, user, 'Testing');

      const locked = await api.pg('spaces').where('id', space.id).first();
      assert.ok(locked.locked_at);
      assert.equal(locked.running, false);
      assert.equal(await storedBytes(space), 1000);
    }
  });

  test('creating stops once the spaces fill the storage limit', async () => {
    const user = await api.createUser();
    await api.createSpace(user, { sandbox_name: 'big-1', stored_bytes: 20 * GB });
    await api.createSpace(user, { sandbox_name: 'big-2', stored_bytes: 11 * GB });

    await assert.rejects(lifecycle.createSpace(user, 'code-server', 'one-more'), {
      status: 403,
      code: 'storage_limit',
      message: 'Your spaces use 31 GB of storage, and you can have 30 GB. Delete a space to make a new one.',
    });

    const { body } = await request('GET', '/users/limits', { cookie: await api.signIn(user) });
    assert.equal(body.data.storage_bytes, 31 * GB);
    assert.equal(body.data.max_storage_gb, 30);
  });

  test("an existing space still starts when its owner's storage is full", async () => {
    const user = await api.createUser();
    const space = await api.createSpace(user, { stored_bytes: 40 * GB });

    await assert.rejects(lifecycle.startSpace(user, space.id), { message: "This space's machine could not be found" });
  });

  test('the nightly check fills in saved machines and leaves drives alone', async () => {
    const user = await api.createUser();
    const classic = await api.createSpace(user, { sandbox_name: 'nightly-classic' });
    const onDrive = await api.createSpace(user, {
      sandbox_name: 'nightly-drive',
      drive_name: 'nightly-drive',
      stored_bytes: 7,
    });
    const listed = (items) => async () => ({ toArray: async () => items });
    Sandbox.list = listed([
      { name: 'nightly-classic', currentSnapshotId: 'snap-a' },
      { name: 'nightly-drive', currentSnapshotId: 'snap-b' },
      { name: 'nightly-empty' },
    ]);
    Snapshot.list = listed([
      { id: 'snap-a', status: 'created', sizeBytes: 3 * GB },
      { id: 'snap-b', status: 'created', sizeBytes: 9 * GB },
    ]);

    assert.deepEqual(await storage.syncStoredSizes(), { checked: 2, updated: 1 });
    assert.equal(await storedBytes(classic), 3 * GB);
    assert.equal(await storedBytes(onDrive), 7);
    assert.deepEqual(await storage.syncStoredSizes(), { checked: 2, updated: 0 });
  });

  test('an admin can see and change how much someone can store', async () => {
    const admin = await api.createUser({ is_superadmin: true });
    const user = await api.createUser();
    await api.createSpace(user, { stored_bytes: 4 * GB });
    const cookie = await api.signIn(admin);

    const list = await request('GET', `/admin/users?search=${user.username}`, { cookie });
    const listed = list.body.data.find((row) => row.id === user.id);
    assert.equal(listed.storageBytes, 4 * GB);
    assert.equal(listed.max_storage_gb, 30);

    const changed = await request('PATCH', `/admin/users/${user.id}`, { cookie, body: { max_storage_gb: 60 } });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.max_storage_gb, 60);

    const tooSmall = await request('PATCH', `/admin/users/${user.id}`, { cookie, body: { max_storage_gb: 0 } });
    assert.equal(tooSmall.status, 400);
  });
});
