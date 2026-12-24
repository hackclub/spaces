import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mock, test } from 'node:test';

const calls = [];
const fakeSandbox = (params) => ({
  name: params.name,
  runCommand: async (command) => {
    calls.push({ name: 'runCommand', command });
    return { exitCode: 0, stdout: async () => '', output: async () => '' };
  },
  domain: (port) => `https://${params.name}-${port}.example`,
});
const drives = new Map();

mock.module('@vercel/sandbox', {
  exports: {
    Sandbox: {
      create: async (params) => {
        calls.push({ name: 'Sandbox.create', params });
        return fakeSandbox(params);
      },
    },
    Snapshot: {},
  },
});
mock.module('@vercel/drives', {
  exports: {
    Drive: {
      getOrCreate: async (params) => {
        calls.push({ name: 'Drive.getOrCreate', params });
        const drive = { name: params.name, delete: async () => drives.delete(params.name) };
        drives.set(params.name, drive);
        return drive;
      },
      get: async ({ name }) => {
        if (!drives.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
        return drives.get(name);
      },
    },
  },
});

const sandboxModule = await import('../src/integrations/vercel-sandbox.js');
const { createImageDesktop, deleteDesktopDrive, runStartupScript } = sandboxModule;

test('an image desktop gets its own Drive as /config and a machine that is not saved', async () => {
  const sandbox = await createImageDesktop('space-abc', {
    image: 'kicad-desktop:0.1.0-3',
    driveName: 'space-abc',
    region: 'fra1',
    vcpus: 4,
  });
  const drive = calls.find((call) => call.name === 'Drive.getOrCreate').params;
  assert.equal(drive.name, 'space-abc');
  assert.equal(drive.region, 'fra1');
  const created = calls.find((call) => call.name === 'Sandbox.create').params;
  assert.equal(created.image, 'kicad-desktop:0.1.0-3');
  assert.equal(created.persistent, false);
  assert.deepEqual(created.failoverRegions, []);
  assert.equal(created.mounts['/config'], drives.get('space-abc'));
  assert.deepEqual(created.resources, { vcpus: 4 });
  assert.match(calls.at(-1).command.args.at(-1), /ln -sfn \/config \/vercel\/sandbox\/config/);
  assert.equal(sandbox.name, 'space-abc');
});

test('deleting a Drive that is already gone is fine', async () => {
  await deleteDesktopDrive('space-abc');
  assert.equal(drives.has('space-abc'), false);
  await deleteDesktopDrive('space-abc');
  await deleteDesktopDrive(null);
});

const oldMachine = ({ bytes = 4096, archive = [] } = {}) => ({
  runCommand: async (command) => {
    calls.push({ name: 'old', command });
    const script = command.args.at(-1);
    const answer = script.startsWith('du -sb') ? `${bytes}\n` : script.includes('sha256sum') ? 'same\n' : '';
    return { exitCode: 0, stdout: async () => answer, output: async () => '' };
  },
  readFile: async () => Readable.from(archive),
});

test('a home folder too big for a Drive is not packed or copied', async () => {
  calls.length = 0;
  const { moveDesktopHome } = sandboxModule;
  const boot = async () => assert.fail('no machine should be created');
  await assert.rejects(moveDesktopHome(oldMachine({ bytes: 2 * 1024 ** 3 }), { boot }), /too big/);
  assert.equal(calls.length, 1);
});

test('a home folder is sent in parts that add up to the whole archive', async () => {
  const { moveDesktopHome } = sandboxModule;
  const MB = 1024 ** 2;
  const archive = Array.from({ length: 70 }, (unused, index) => Buffer.alloc(MB, index));
  const parts = [];
  const boot = async () => ({
    ...oldMachine(),
    writeFiles: async (files) => parts.push(...files),
    stop: async () => {},
    delete: async () => {},
  });

  const { details } = await moveDesktopHome(oldMachine({ archive }), { boot });

  assert.deepEqual(
    parts.map((part) => [part.path, part.content.length / MB]),
    [
      ['/tmp/spaces-move.tar.0000', 32],
      ['/tmp/spaces-move.tar.0001', 32],
      ['/tmp/spaces-move.tar.0002', 6],
    ],
  );
  assert.ok(Buffer.concat(parts.map((part) => part.content)).equals(Buffer.concat(archive)));
  assert.equal(details.bytes, 4096);
});

test('desktop scripts run as the desktop user with or without Docker', async () => {
  calls.length = 0;
  await runStartupScript(fakeSandbox({ name: 'space-x' }), { desktop: true });
  const script = calls[0].command.args.at(-1);
  assert.match(script, /docker exec -i -u abc/);
  assert.match(
    script,
    /sudo -u abc --preserve-env=GITHUB_LOGIN_TOKEN,GITHUB_LOGIN,GIT_NAME,GIT_EMAIL HOME=\/config bash -s/,
  );
  assert.match(script, /startup\.sh/);
});

test('an image desktop starts with Docker-in-Docker off and without the API secrets', async () => {
  calls.length = 0;
  const { startImageDesktop } = sandboxModule;
  await startImageDesktop(fakeSandbox({ name: 'space-y' }), { password: 'pw', env: { TITLE: 'KiCad' } });
  const start = calls.at(-1).command;
  assert.equal(start.env.START_DOCKER, 'false');
  assert.equal(start.args[0], '-c');
  assert.equal(start.env.CUSTOM_PORT, '3010');
  assert.equal(start.env.CUSTOM_HTTPS_PORT, '3011');
  assert.match(start.args.at(-1), /http:\/\/127\.0\.0\.1:3010\//);
  assert.equal(start.env.TITLE, 'KiCad');
  assert.match(start.args.at(-1), /env -u SPACE_PASSWORD -u SPACE_TICKET -u CONFIG /);
  assert.match(start.args.at(-1), /setsid -f unshare --pid --fork --mount-proc \/init/);
});
