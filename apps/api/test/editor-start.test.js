import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { finished } from './support/commands.js';
import { recordLogs } from './support/limits.js';
import { setupCodeServer, startCodeServer } from '../src/integrations/vercel-sandbox.js';

const canRun = process.platform === 'linux' ? false : 'these scripts only run on Linux';

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {net.AddressInfo} */ (server.address());
      server.close(() => resolve(port));
    });
  });

const EDITOR_SERVER = `
const http = require('node:http');
const [port, log] = process.argv.slice(-2);
const started = String(process.pid);
http.createServer((req, res) => res.end(started)).listen(Number(port), '127.0.0.1');
require('node:fs').appendFileSync(log, 'serve\\n');
`;

const EDITOR_COMMAND = `#!/bin/bash
case "$1" in
  --list-extensions) cat "$EXTENSIONS_FILE" 2>/dev/null ;;
  --install-extension)
    [ "$2" != "$BROKEN_EXTENSION" ] || { echo "no such extension"; exit 1; }
    "$EDITOR_DIR/lib/node" -e 'setTimeout(() => {}, 300)' || exit 1
    echo "$2" >> "$EXTENSIONS_FILE"
    echo "install $2" >> "$EDITOR_LOG" ;;
  *) exec "$EDITOR_DIR/lib/node" "$EDITOR_DIR/server.cjs" "$EDITOR_PORT" "$EDITOR_LOG" ;;
esac
`;

describe('starting VS Code', { skip: canRun }, () => {
  let folder;
  let home;
  let editorDir;
  let ports;
  let children;
  let commands;
  let missingEditor;
  let failing;
  let extraEnv;
  let delays;

  /** @typedef {{ cmd: string, args: string[], env?: Record<string, string>, sudo?: boolean }} Command */

  const here = (text) =>
    String(text)
      .replaceAll('/usr/lib/code-server', editorDir)
      .replaceAll('/opt/spaces-desktop', path.join(folder, 'spaces-desktop'))
      .replaceAll('/dev/shm', path.join(folder, 'shm'))
      .replaceAll('/tmp/spaces-', path.join(folder, 'spaces-'))
      .replaceAll('127.0.0.1:8080', `127.0.0.1:${ports.login}`)
      .replaceAll('127.0.0.1:8081', `127.0.0.1:${ports.editor}`)
      .replaceAll('seq 1 600)', 'seq 1 80)')
      .replaceAll('"$i" = 600 ]', '"$i" = 80 ]');

  /** @param {{ args: string[], env?: Record<string, string> }} command */
  const kindOf = ({ env = {} }) => {
    if (env.CODE_SERVER_VERSION) return 'install editor';
    if (env.VSCODE_PROXY_URI) return 'launch editor';
    if (env.FILES) return 'install login';
    if (env.SERVER) return 'launch login';
    if (env.SPACE_TICKET) return 'check';
    if (env.REPO) return 'copy repo';
    if (env.APPLY_DEFAULTS_SCRIPT) return 'set up editor';
    return 'other';
  };

  const addEditor = () => {
    fs.mkdirSync(path.join(editorDir, 'lib'), { recursive: true });
    fs.symlinkSync(process.execPath, path.join(editorDir, 'lib', 'node'));
    fs.writeFileSync(path.join(editorDir, 'server.cjs'), EDITOR_SERVER);
    const command = path.join(folder, 'bin', 'code-server');
    fs.writeFileSync(`${command}.new`, EDITOR_COMMAND, { mode: 0o755 });
    fs.renameSync(`${command}.new`, command);
  };

  const sandbox = {
    name: 'space-abc',
    domain: () => 'https://space.example',
    /** @param {Command} command */
    runCommand: async (command) => {
      const { cmd, args, env = {} } = command;
      const kind = kindOf(command);
      commands.push({ kind, args, env });
      if (delays[kind]) await new Promise((resolve) => setTimeout(resolve, delays[kind]));
      if (failing[kind]) return finished({ exitCode: 1, stderr: failing[kind] });
      if (kind === 'install editor' && missingEditor) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        addEditor();
        return finished();
      }
      const child = spawn(cmd, args.map(here), {
        env: {
          PATH: `${path.join(folder, 'bin')}:${process.env.PATH}`,
          HOME: home,
          EDITOR_DIR: editorDir,
          EDITOR_PORT: String(ports.editor),
          EDITOR_LOG: path.join(folder, 'editor.log'),
          EXTENSIONS_FILE: path.join(folder, 'extensions'),
          ...Object.fromEntries(Object.entries(env).map(([key, value]) => [key, here(value)])),
          ...(kind === 'launch login'
            ? {
                PORT: String(ports.login),
                TARGET_PORT: String(ports.editor),
                SPACE_ACTIVITY_FILE: `${folder}/activity`,
              }
            : {}),
          ...extraEnv,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      children.push(child);
      const output = [];
      child.stdout.on('data', (data) => output.push({ stream: 'stdout', data: String(data) }));
      child.stderr.on('data', (data) => output.push({ stream: 'stderr', data: String(data) }));
      const ended = new Promise((resolve) => child.once('exit', (code) => setTimeout(() => resolve(code ?? 137), 20)));
      return {
        logs: () =>
          Object.assign(
            (async function* () {
              await ended;
              yield* output;
            })(),
            { close: () => {} },
          ),
        wait: async () => ({ exitCode: await ended }),
        kill: async () => child.kill('SIGKILL'),
      };
    },
  };

  const read = (name) => {
    try {
      return fs.readFileSync(path.join(folder, name), 'utf8');
    } catch {
      return '';
    }
  };

  const eventually = async (check) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (check()) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  };

  const settings = () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(home, '.local/share/code-server/User/settings.json'), 'utf8'));
    } catch {
      return {};
    }
  };

  const editorPid = async () => (await fetch(`http://127.0.0.1:${ports.editor}/healthz`)).text();
  const project = () => path.join(folder, 'robot-arm');
  const start = (setUp = {}, password = 'secret') =>
    startCodeServer(sandbox, { password, workspacePath: project(), setUp });

  beforeEach(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-start-'));
    home = path.join(folder, 'home');
    editorDir = path.join(folder, 'code-server');
    ports = { login: await freePort(), editor: await freePort() };
    children = [];
    commands = [];
    missingEditor = false;
    failing = {};
    extraEnv = {};
    delays = {};
    for (const dir of ['home', 'bin', 'shm']) fs.mkdirSync(path.join(folder, dir));
    addEditor();
  });

  afterEach(async () => {
    for (const { pid } of children) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {}
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });

  test('a new space is ready with its folder, login, Hackatime extension and settings', async () => {
    await Promise.all([
      setupCodeServer(sandbox, { workspacePath: project(), hackatimeApiKey: null }),
      start({ extensions: 'golang.go', theme: { name: 'Nord', extension: 'arcticicestudio.nord' }, addWakatime: true }),
    ]);
    assert.match(read('extensions'), /^wakatime\.vscode-wakatime$/m);
    assert.ok(read('robot-arm/README.md').length > 0);
    assert.equal((await fetch(`http://127.0.0.1:${ports.login}/`)).status, 401);
    assert.ok(await eventually(() => settings()['workbench.colorTheme']));
    assert.deepEqual(settings(), { 'files.autoSave': 'afterDelay', 'workbench.colorTheme': 'Nord' });
    assert.deepEqual(read('extensions').trim().split('\n'), [
      'wakatime.vscode-wakatime',
      'golang.go',
      'arcticicestudio.nord',
    ]);
  });

  test('nothing is installed into the editor before the old one is gone', async () => {
    await start({ extensions: 'golang.go' });
    assert.ok(await eventually(() => read('extensions').includes('golang.go')));
    const first = await editorPid();
    delays = { 'launch editor': 200 };
    await start({ extensions: 'golang.go\nrust-lang.rust-analyzer', addWakatime: true }, 'another');
    assert.notEqual(await editorPid(), first);
    assert.match(read('extensions'), /wakatime/);
    assert.ok(await eventually(() => read('extensions').includes('rust-analyzer')));
  });

  test('a start next to an old login waits for the new one', async () => {
    await start();
    delays = { 'launch login': 1000 };
    await start({}, 'another');
    assert.equal(commands.filter(({ kind }) => kind === 'check').length, 2);
  });

  test('a machine without the editor waits for its install', async () => {
    fs.rmSync(path.join(folder, 'bin', 'code-server'));
    fs.rmSync(editorDir, { recursive: true });
    missingEditor = true;
    await start({ addWakatime: true });
    assert.match(read('extensions'), /wakatime/);
  });

  test('an editor that cannot be installed fails the start with the reason', async () => {
    failing = { 'install editor': 'No space left on device' };
    await assert.rejects(start(), /No space left on device/);
  });

  test('an editor that does not start is named in the error', async () => {
    fs.writeFileSync(path.join(folder, 'bin', 'code-server'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    await assert.rejects(start(), { output: "the editor didn't start\n" });
  });

  test('a login that does not start is named in the error', async () => {
    const { runCommand } = sandbox;
    sandbox.runCommand = (command) =>
      kindOf(command) === 'launch login' ? Promise.resolve(finished()) : runCommand(command);
    try {
      await assert.rejects(start(), { output: "the space login didn't start\n" });
    } finally {
      sandbox.runCommand = runCommand;
    }
  });

  test('a Hackatime extension that fails is logged, and the rest is still set up', async (t) => {
    extraEnv = { BROKEN_EXTENSION: 'wakatime.vscode-wakatime' };
    const lines = recordLogs(t);
    await start({ extensions: 'golang.go', addWakatime: true });
    assert.ok(lines.some((line) => line.includes('Failed to install extension wakatime.vscode-wakatime')));
    assert.ok(await eventually(() => read('extensions').includes('golang.go')));
  });

  test('a repo is copied into the folder the editor already opened', async () => {
    const repo = path.join(folder, 'repo');
    for (const args of [
      ['init', '-q', repo],
      ['-C', repo, '-c', 'user.name=a', '-c', 'user.email=a@example.com', 'commit', '-q', '--allow-empty', '-m', 'one'],
    ]) {
      await new Promise((resolve) => spawn('git', args).once('exit', resolve));
    }
    fs.mkdirSync(project());
    await Promise.all([
      setupCodeServer(sandbox, { workspacePath: project(), hackatimeApiKey: null, repoUrl: repo }),
      start(),
    ]);
    assert.ok(fs.existsSync(path.join(project(), '.git')));
  });

  test('a repo that cannot be copied is tried with the GitHub login, then refused', async () => {
    const setUp = setupCodeServer(sandbox, {
      workspacePath: project(),
      hackatimeApiKey: null,
      repoUrl: path.join(folder, 'missing'),
      cloneToken: 'gho_fake',
    });
    await assert.rejects(setUp, { status: 400, message: /Couldn't copy that repo/ });
    const clones = commands.filter(({ kind }) => kind === 'copy repo');
    assert.equal(clones.length, 2);
    assert.ok(clones.every(({ args }) => !args.join(' ').includes('gho_fake')));
  });

  test('the space secret stays out of every command line', async () => {
    await start({ addWakatime: true }, 'very-secret');
    assert.ok(commands.every(({ args }) => !args.join(' ').includes('very-secret')));
  });
});
