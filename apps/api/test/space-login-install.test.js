import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { finished } from './support/commands.js';
import { recordLogs } from './support/limits.js';
import { startCodeServer, startImageDesktop } from '../src/integrations/vercel-sandbox.js';

const INSTALLED_IN = '/opt/spaces-desktop';
const runtime = fileURLToPath(new URL('../../space-runtime/', import.meta.url));
const canRun = process.platform === 'linux' ? false : 'these scripts only run on Linux';

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {net.AddressInfo} */ (server.address());
      server.close(() => resolve(port));
    });
  });

const answers = async (port) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await fetch(`http://127.0.0.1:${port}/healthz`).catch(() => null);
    if (response?.ok) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
};

describe('installing and starting the space login', { skip: canRun }, () => {
  let folder;
  let dir;
  let port;
  let commands;
  let children;
  let failInstall;

  /** @typedef {{ cmd: string, args: string[], env?: Record<string, string>, sudo?: boolean }} Command */

  const here = (text) => String(text).replaceAll(INSTALLED_IN, dir);

  const sandbox = {
    name: 'space-abc',
    domain: () => 'https://space.example',
    writeFiles: () => assert.fail('the files travel with the command'),
    /** @param {Command} command */
    runCommand: async ({ cmd, args, env = {}, sudo = false }) => {
      const kind = env.FILES ? 'install' : env.SERVER ? 'launch' : cmd === 'test' ? 'look' : 'other';
      commands.push({ kind, sudo, waits: Boolean(env.LOGIN_VERSION) });
      if (kind === 'other') return finished();
      if (kind === 'install' && failInstall) return finished({ exitCode: 1, stderr: 'No space left on device' });
      const options = {
        env: {
          PATH: process.env.PATH,
          ...Object.fromEntries(Object.entries(env).map(([key, value]) => [key, here(value)])),
          ...(env.PORT ? { PORT: String(port), SPACE_ACTIVITY_FILE: path.join(folder, 'activity.json') } : {}),
        },
      };
      if (kind === 'launch') {
        children.push(spawn(cmd, args.map(here), { ...options, stdio: 'ignore' }));
        return finished();
      }
      const { status, stdout, stderr } = spawnSync(cmd, args.map(here), { ...options, encoding: 'utf8' });
      return finished({ exitCode: status ?? 1, stdout, stderr });
    },
  };

  const startDesktop = () => startImageDesktop(sandbox, { password: 'secret' });
  const kinds = () => commands.map(({ kind }) => kind);
  const filesIn = (root) =>
    fs
      .readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
      .sort();

  const stopChildren = async () => {
    await Promise.all(
      children.splice(0).map((child) => {
        if (child.exitCode !== null || child.signalCode) return null;
        const gone = new Promise((resolve) => child.once('exit', resolve));
        child.kill('SIGKILL');
        return gone;
      }),
    );
  };

  beforeEach(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'space-login-'));
    dir = path.join(folder, 'spaces-desktop');
    port = await freePort();
    commands = [];
    children = [];
    failInstall = false;
  });

  afterEach(async () => {
    await stopChildren();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test('a new space gets every file and a running login from two commands sent together', async () => {
    await startDesktop();
    assert.deepEqual(kinds(), ['install', 'launch', 'other']);
    assert.deepEqual(
      commands.slice(0, 2).map(({ sudo }) => sudo),
      [true, false],
    );
    for (const [from, to] of [
      ['desktop', 'app'],
      ['shared', 'shared'],
    ]) {
      const wanted = filesIn(path.join(runtime, from));
      assert.deepEqual(filesIn(path.join(dir, to)), wanted);
      for (const file of wanted) {
        assert.ok(
          fs.readFileSync(path.join(dir, to, file)).equals(fs.readFileSync(path.join(runtime, from, file))),
          file,
        );
      }
    }
    assert.equal(fs.existsSync(`${dir}.new`), false);
    assert.equal(await answers(port), true);
  });

  test('an up-to-date login is left alone and started', async () => {
    await startDesktop();
    await stopChildren();
    const { ino, mtimeMs } = fs.statSync(path.join(dir, 'VERSION'));
    await startDesktop();
    const after = fs.statSync(path.join(dir, 'VERSION'));
    assert.deepEqual([after.ino, after.mtimeMs], [ino, mtimeMs]);
    assert.equal(await answers(port), true);
  });

  test('an old login is replaced, leftovers included', async () => {
    fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'VERSION'), 'old');
    fs.writeFileSync(path.join(dir, 'app', 'removed-since.mjs'), '');
    fs.mkdirSync(`${dir}.new`);
    fs.writeFileSync(path.join(`${dir}.new`, 'half-copied.mjs'), '');
    await startDesktop();
    assert.equal(fs.existsSync(path.join(dir, 'app', 'removed-since.mjs')), false);
    assert.equal(fs.existsSync(path.join(dir, 'half-copied.mjs')), false);
    assert.equal(await answers(port), true);
  });

  test('when the update fails, the login already there is started', async (t) => {
    await startDesktop();
    await stopChildren();
    fs.writeFileSync(path.join(dir, 'VERSION'), 'old');
    commands.length = 0;
    failInstall = true;
    const lines = recordLogs(t);
    await startDesktop();
    assert.deepEqual(kinds(), ['install', 'launch', 'look', 'launch', 'other']);
    assert.deepEqual(
      commands.filter(({ kind }) => kind === 'launch').map(({ waits }) => waits),
      [true, false],
    );
    assert.equal(await answers(port), true);
    assert.ok(lines.some((line) => line.includes('Failed to update the desktop login')));
  });

  test('when the first install fails, the start fails with the reason', async () => {
    failInstall = true;
    await assert.rejects(startDesktop(), /No space left on device/);
    assert.deepEqual(kinds(), ['install', 'launch', 'look']);
  });

  test('a broken file leaves the installed login untouched', async () => {
    await startDesktop();
    await stopChildren();
    fs.writeFileSync(path.join(dir, 'VERSION'), 'old');
    const { runCommand } = sandbox;
    sandbox.runCommand = (/** @type {Command} */ command) =>
      runCommand(
        command.env?.FILES ? { ...command, env: { ...command.env, FILES: 'app/server.mjs bm9wZQ==' } } : command,
      );
    try {
      await startDesktop();
    } finally {
      sandbox.runCommand = runCommand;
    }
    assert.equal(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8'), 'old');
    assert.equal(fs.existsSync(`${dir}.new`), false);
    assert.equal(await answers(port), true);
  });

  test('VS Code starts without waiting for the login', async () => {
    const { runCommand } = sandbox;
    const order = [];
    sandbox.runCommand = async (/** @type {Command} */ command) => {
      const editor = command.env?.VSCODE_PROXY_URI;
      if (command.env?.FILES) await new Promise((resolve) => setTimeout(resolve, 100));
      if (command.env?.FILES || editor) order.push(editor ? 'editor' : 'login');
      return editor ? finished() : runCommand(command);
    };
    try {
      await startCodeServer(sandbox, { password: 'secret', workspacePath: '/vercel/sandbox/robot-arm' });
    } finally {
      sandbox.runCommand = runCommand;
    }
    assert.deepEqual(order, ['editor', 'login']);
    assert.equal(await answers(port), true);
  });
});

test('the space login fits in one command', async () => {
  let files = '';
  await startImageDesktop(
    {
      domain: () => 'https://space.example',
      runCommand: async (/** @type {{ env?: Record<string, string> }} */ { env }) => {
        files ||= env?.FILES ?? '';
        return finished();
      },
    },
    { password: 'secret' },
  );
  assert.ok(files.length > 0 && files.length < 100 * 1024, `${files.length} characters`);
});
