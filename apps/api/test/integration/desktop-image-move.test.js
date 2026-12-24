import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { after, before, beforeEach, describe, test } from 'node:test';
import { needsDatabase } from '../support/environment.js';

describe('desktop spaces moving to their prebuilt image', { skip: needsDatabase }, () => {
  let api;
  let lifecycle;
  /** @type {any} */
  let Sandbox;
  /** @type {any} */
  let Drive;
  let saved;
  const sandboxes = new Map();
  const drives = new Map();
  const failures = { send: false, hangSend: false, unpack: false, damage: false };
  const events = [];
  const sent = [];

  const notFound = () => Object.assign(new Error('Not found'), { response: { status: 404 } });

  const fakeSandbox = (name, params = {}) => {
    const sandbox = {
      name,
      params,
      timeout: 0,
      scripts: [],
      deleted: false,
      runCommand: async (command) => {
        const script = command.args.at(-1);
        sandbox.scripts.push(script);
        if (failures.unpack && script.includes('| tar -xpf -')) {
          return { exitCode: 1, stdout: async () => '', output: async () => 'no' };
        }
        if (script.includes('sha256sum')) {
          const damaged = failures.damage && Boolean(params.mounts);
          return { exitCode: 0, stdout: async () => (damaged ? 'other\n' : 'same\n'), output: async () => '' };
        }
        return {
          exitCode: 0,
          stdout: async () => (script.startsWith('du -sb') ? '4096\n' : ''),
          output: async () => '',
        };
      },
      readFile: async () => Readable.from([Buffer.from('home '), Buffer.from('folder')]),
      writeFiles: async (files) => {
        if (failures.send) throw new Error('send failed');
        if (failures.hangSend) await new Promise(() => {});
        sent.push(...files.map(({ path, content }) => ({ to: name, path, content: String(content) })));
      },
      update: async () => {},
      stop: async () => {
        events.push(`stop ${name}`);
      },
      delete: async () => {
        events.push(`delete ${name}`);
        sandbox.deleted = true;
        sandboxes.delete(name);
      },
      domain: (port) => `https://${name}-${port}.example`,
    };
    events.push(`create ${name}`);
    sandboxes.set(name, sandbox);
    return sandbox;
  };

  const fakeDrive = (name, params) => {
    const drive = {
      name,
      params,
      deleted: false,
      delete: async () => {
        drive.deleted = true;
        drives.delete(name);
      },
    };
    drives.set(name, drive);
    return drive;
  };

  const turnOn = async ({ freecad = true, everyone = false } = {}) => {
    await api.pg('space_type_settings').del();
    await api.pg('app_settings').del();
    if (freecad) await api.pg('space_type_settings').insert({ type: 'freecad', prebuilt_image: true });
    if (everyone) await api.pg('app_settings').insert({ key: 'desktop_images_for_everyone', value: 'true' });
  };

  const oldFreecadSpace = async (fields = {}) => {
    const user = await api.createUser(fields);
    const name = `space-${crypto.randomUUID()}`;
    fakeSandbox(name);
    const [space] = await api
      .pg('spaces')
      .insert({
        user_id: user.id,
        sandbox_name: name,
        type: 'freecad',
        name: 'FreeCAD',
        region: 'arn1',
        workspace_dir: '/vercel/sandbox/config',
        running: false,
      })
      .returning('*');
    return { user, space };
  };

  const reload = (space) => api.pg('spaces').where('id', space.id).first();

  before(async () => {
    api = await import('../support/api.js');
    await api.resetDatabase();
    lifecycle = await import('../../src/modules/spaces/lifecycle.service.js');
    ({ Sandbox } = await import('@vercel/sandbox'));
    ({ Drive } = await import('@vercel/drives'));
    saved = { create: Sandbox.create, get: Sandbox.get, getOrCreate: Drive.getOrCreate, driveGet: Drive.get };
    Sandbox.create = async (params) => fakeSandbox(params.name, params);
    Sandbox.get = async ({ name }) => {
      if (!sandboxes.has(name)) throw notFound();
      return sandboxes.get(name);
    };
    Drive.getOrCreate = async (params) => drives.get(params.name) ?? fakeDrive(params.name, params);
    Drive.get = async ({ name }) => {
      if (!drives.has(name)) throw notFound();
      return drives.get(name);
    };
  });

  beforeEach(() => {
    Object.assign(failures, { send: false, hangSend: false, unpack: false, damage: false });
    events.length = 0;
    sent.length = 0;
  });

  after(() => {
    if (!saved) return;
    Object.assign(Sandbox, { create: saved.create, get: saved.get });
    Object.assign(Drive, { getOrCreate: saved.getOrCreate, get: saved.driveGet });
  });

  test("a beta tester's old space copies its home folder to a Drive on its next start", async () => {
    await turnOn();
    const { user, space } = await oldFreecadSpace({ beta_access: true });
    const old = sandboxes.get(space.sandbox_name);

    await lifecycle.startSpace(user, space.id);

    const row = await reload(space);
    assert.notEqual(row.sandbox_name, space.sandbox_name);
    assert.equal(row.drive_name, row.sandbox_name);
    assert.equal(row.region, 'fra1');
    assert.equal(row.running, true);
    assert.deepEqual(sent, [{ to: row.sandbox_name, path: '/tmp/spaces-move.tar.0000', content: 'home folder' }]);
    assert.equal(drives.get(row.drive_name).params.region, 'fra1');

    const machine = sandboxes.get(row.sandbox_name);
    assert.match(machine.params.image, /^freecad-desktop:/);
    assert.equal(machine.params.mounts['/config'], drives.get(row.drive_name));
    assert.deepEqual(
      events.filter((event) => !event.startsWith(`create ${space.sandbox_name}`)),
      [
        `create ${row.sandbox_name}`,
        `stop ${row.sandbox_name}`,
        `delete ${row.sandbox_name}`,
        `create ${row.sandbox_name}`,
        `delete ${space.sandbox_name}`,
      ],
    );
    assert.ok(old.scripts.some((script) => script.includes('tar --numeric-owner -C "$CONFIG" -cf')));
    assert.equal(old.deleted, true);
  });

  test('without beta access nothing moves until desktop images are on for everyone', async () => {
    await turnOn();
    const { user, space } = await oldFreecadSpace();
    await lifecycle.startSpace(user, space.id);
    const row = await reload(space);
    assert.equal(row.drive_name, null);
    assert.equal(row.sandbox_name, space.sandbox_name);
    assert.equal(sandboxes.get(space.sandbox_name).deleted, false);
    await lifecycle.stopSpace(user, space.id);

    await turnOn({ everyone: true });
    await lifecycle.startSpace(user, space.id);
    const moved = await reload(space);
    assert.equal(moved.drive_name, moved.sandbox_name);
    assert.notEqual(moved.sandbox_name, space.sandbox_name);
  });

  test('the switch for everyone does nothing for a type whose prebuilt image is off', async () => {
    await turnOn({ freecad: false, everyone: true });
    const { user, space } = await oldFreecadSpace({ beta_access: true });
    await lifecycle.startSpace(user, space.id);
    assert.equal((await reload(space)).drive_name, null);
  });

  test('if the copy fails the space starts the old way and keeps its machine', async () => {
    await turnOn({ everyone: true });
    failures.send = true;
    const { user, space } = await oldFreecadSpace();
    const drivesBefore = new Set(drives.keys());

    await lifecycle.startSpace(user, space.id);

    const row = await reload(space);
    assert.equal(row.running, true);
    assert.equal(row.drive_name, null);
    assert.equal(row.sandbox_name, space.sandbox_name);
    assert.equal(row.region, 'arn1');
    assert.equal(sandboxes.get(space.sandbox_name).deleted, false);
    assert.deepEqual(new Set(drives.keys()), drivesBefore);
  });

  const assertStartedTheOldWay = async (space, machinesBefore, drivesBefore) => {
    const row = await reload(space);
    assert.equal(row.running, true);
    assert.equal(row.transition, null);
    assert.equal(row.drive_name, null);
    assert.equal(row.sandbox_name, space.sandbox_name);
    assert.equal(sandboxes.get(space.sandbox_name).deleted, false);
    assert.deepEqual([...sandboxes.keys()], machinesBefore);
    assert.deepEqual([...drives.keys()], drivesBefore);
  };

  test('a copy that never finishes is given up on, and the space starts the old way', async () => {
    await turnOn({ everyone: true });
    failures.hangSend = true;
    const { user, space } = await oldFreecadSpace();
    const before = [[...sandboxes.keys()], [...drives.keys()]];

    await lifecycle.startSpace(user, space.id, { moveLimitMs: 300 });

    await assertStartedTheOldWay(space, before[0], before[1]);
  });

  test('a new machine that cannot be set up is removed, not left running', async () => {
    await turnOn({ everyone: true });
    failures.unpack = true;
    const { user, space } = await oldFreecadSpace();
    const before = [[...sandboxes.keys()], [...drives.keys()]];

    await lifecycle.startSpace(user, space.id);

    await assertStartedTheOldWay(space, before[0], before[1]);
  });

  test('if the files do not match after the copy, the old machine is kept', async () => {
    await turnOn({ everyone: true });
    failures.damage = true;
    const { user, space } = await oldFreecadSpace();
    const before = [[...sandboxes.keys()], [...drives.keys()]];

    await lifecycle.startSpace(user, space.id);

    await assertStartedTheOldWay(space, before[0], before[1]);
  });
});
