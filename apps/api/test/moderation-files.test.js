import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { finished } from './support/commands.js';

const machines = new Map();
const driveFiles = new Map();
const driveCalls = [];

const driveError = (code) => Object.assign(new Error(code), { code });

const fakeFs = (entries) => ({
  stat: async (target) => {
    driveCalls.push(['stat', target]);
    const entry = entries[target];
    if (!entry) throw driveError('ENOENT');
    return { path: target, ...entry };
  },
  readdir: async (dir) => {
    driveCalls.push(['readdir', dir]);
    const prefix = dir === '/' ? '/' : `${dir}/`;
    return (async function* () {
      for (const [entryPath, entry] of Object.entries(entries)) {
        const rest = entryPath.slice(prefix.length);
        if (entryPath.startsWith(prefix) && rest && !rest.includes('/')) yield { path: entryPath, ...entry };
      }
    })();
  },
  readFile: async (target) => {
    driveCalls.push(['readFile', target]);
    return new TextEncoder().encode(entries[target].content);
  },
});

mock.module('@vercel/sandbox', {
  exports: {
    Sandbox: {
      get: async ({ name }) => {
        if (!machines.has(name)) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
        return machines.get(name);
      },
    },
    Snapshot: {},
  },
});
mock.module('@vercel/drives', {
  exports: {
    Drive: {
      get: async ({ name }) => ({ name, fs: driveFiles.get(name) }),
    },
  },
});

const { cleanPath, parentPath, listDirectory, readSpaceFile } =
  await import('../src/modules/moderation/moderation.service.js');

const classic = { id: 1, sandbox_name: 'space-classic', drive_name: null };
const image = { id: 2, sandbox_name: 'space-image', drive_name: 'space-image' };

const file = (content, extra = {}) => ({
  type: 'file',
  size: content.length,
  mode: 420,
  mtime: 1797782793718,
  content,
  ...extra,
});
const dir = () => ({ type: 'dir', size: 60, mode: 493, mtime: 1797782793718 });

driveFiles.set(
  'space-image',
  fakeFs({
    '/': dir(),
    '/proj': dir(),
    '/proj/board.kicad_pcb': file('(kicad_pcb)'),
    '/proj/sub': dir(),
    '/proj/link': { type: 'symlink', size: 7, mode: 511, mtime: 1797782793718, linkTarget: '../.ssh' },
    '/.ssh': dir(),
    '/.ssh/id': file('secret'),
    '/.config': dir(),
    '/.config/chromium': dir(),
    '/.config/chromium/Cookies': file('secret'),
    '/.config/chromium-notes': file('mine'),
    '/big.bin': file('x'.repeat(10), { size: 5 * 1024 * 1024 }),
  }),
);

test('image spaces browse their saved folder, and the workspace shortcut lands there', () => {
  assert.equal(cleanPath(image, '/vercel/sandbox'), '/vercel/sandbox/config');
  assert.equal(cleanPath(image, ''), '/vercel/sandbox/config');
  assert.equal(cleanPath(image, '/vercel/sandbox/config/proj/../proj'), '/vercel/sandbox/config/proj');
  assert.throws(() => cleanPath(image, '/vercel/sandbox/workspace'), /inside \/vercel\/sandbox\/config/);
  assert.equal(parentPath(image, '/vercel/sandbox/config'), null);
  assert.equal(parentPath(image, '/vercel/sandbox/config/proj'), '/vercel/sandbox/config');
  assert.equal(cleanPath(classic, ''), '/vercel/sandbox');
  assert.equal(parentPath(classic, '/vercel/sandbox'), null);
});

test('a stopped image space is listed from its Drive without starting a machine', async () => {
  const entries = await listDirectory(image, '/vercel/sandbox/config/proj');
  assert.deepEqual(
    entries.map(({ name, type }) => [name, type]),
    [
      ['sub', 'folder'],
      ['board.kicad_pcb', 'file'],
      ['link', 'link'],
    ],
  );
  assert.equal(entries[1].modified, new Date(1797782793718).toISOString());
  assert.ok(driveCalls.some(([call, target]) => call === 'readdir' && target === '/proj'));

  const root = await listDirectory(image, '/vercel/sandbox/config');
  assert.deepEqual(root.map(({ name }) => name).sort(), ['.config', '.ssh', 'big.bin', 'proj']);
});

test('a stopped image space reads files from its Drive within the size limit', async () => {
  const content = await readSpaceFile(image, '/vercel/sandbox/config/proj/board.kicad_pcb', { maxBytes: 1024 });
  assert.equal(content.toString('utf8'), '(kicad_pcb)');
  await assert.rejects(readSpaceFile(image, '/vercel/sandbox/config/big.bin', { maxBytes: 1024 * 1024 }), /5 MB/);
  await assert.rejects(readSpaceFile(image, '/vercel/sandbox/config/proj', { maxBytes: 1024 }), /does not exist/);
  await assert.rejects(readSpaceFile(image, '/vercel/sandbox/config/nope', { maxBytes: 1024 }), /does not exist/);
});

test('Drive reads refuse key files and anything reached through a link', async () => {
  await assert.rejects(readSpaceFile(image, '/vercel/sandbox/config/.ssh/id', { maxBytes: 1024 }), /login or key file/);
  await assert.rejects(listDirectory(image, '/vercel/sandbox/config/.ssh'), /login or key file/);
  await assert.rejects(readSpaceFile(image, '/vercel/sandbox/config/proj/link/id', { maxBytes: 1024 }), /a link/);
  await assert.rejects(listDirectory(image, '/vercel/sandbox/config/proj/link'), /a link/);
  assert.ok(!driveCalls.some(([call, target]) => call === 'readFile' && target.includes('.ssh')));
});

test("staff can't read the browser logins in someone's space", async () => {
  const config = '/vercel/sandbox/config/.config';
  await assert.rejects(readSpaceFile(image, `${config}/chromium/Cookies`, { maxBytes: 1024 }), /login or key file/);
  await assert.rejects(listDirectory(image, `${config}/chromium`), /login or key file/);
  await assert.rejects(listDirectory(image, '/vercel/sandbox/config/.cache/chromium'), /login or key file/);
  const content = await readSpaceFile(image, `${config}/chromium-notes`, { maxBytes: 1024 });
  assert.equal(content.toString('utf8'), 'mine');
});

test('a running image space is read inside its machine, with /config as the root', async () => {
  const commands = [];
  machines.set('space-image', {
    status: 'running',
    runCommand: async (command) => {
      commands.push(command);
      return finished({ stdout: 'f\t11\t1797782793.718\tboard.kicad_pcb\n' });
    },
  });
  const before = driveCalls.length;
  const entries = await listDirectory(image, '/vercel/sandbox/config/proj');
  assert.deepEqual(
    entries.map(({ name }) => name),
    ['board.kicad_pcb'],
  );
  assert.equal(commands[0].env.TARGET, '/config/proj');
  assert.equal(commands[0].env.ROOT, '/config');
  assert.equal(driveCalls.length, before);
  machines.delete('space-image');
});

test('a stopped image machine still left behind is not woken up', async () => {
  machines.set('space-image', {
    status: 'stopped',
    runCommand: async () => assert.fail('a stopped image machine should not be used'),
  });
  const entries = await listDirectory(image, '/vercel/sandbox/config/proj');
  assert.equal(entries.length, 3);
  machines.delete('space-image');
});

test('classic spaces keep browsing inside their machine', async () => {
  const commands = [];
  machines.set('space-classic', {
    status: 'stopped',
    runCommand: async (command) => {
      commands.push(command);
      return finished({ stdout: 'd\t60\t1797782793.718\tworkspace\n' });
    },
  });
  const entries = await listDirectory(classic, '/vercel/sandbox');
  assert.deepEqual(
    entries.map(({ name }) => name),
    ['workspace'],
  );
  assert.equal(commands[0].env.TARGET, '/vercel/sandbox');
  assert.equal(commands[0].env.ROOT, '/vercel/sandbox');
});
