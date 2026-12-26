import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInSpace } from '../src/integrations/vercel-sandbox.js';

const KB = 1024;

const untilAborted = (signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, 30000);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

const fakeSandbox = ({ lines, exitCode = 0, hangs = false, exits = true }) => {
  const seen = { read: 0, killed: null, closed: false, params: null };
  const logs = ({ signal }) =>
    Object.assign(
      (async function* () {
        for (const line of lines()) {
          seen.read += line.data.length;
          yield line;
        }
        if (hangs) await untilAborted(signal);
      })(),
      { close: () => (seen.closed = true) },
    );
  const command = {
    logs,
    kill: async (signal) => (seen.killed = signal),
    wait: async ({ signal }) => {
      if (!exits) await untilAborted(signal);
      return { exitCode };
    },
  };
  return {
    seen,
    runCommand: async (params) => {
      seen.params = params;
      return command;
    },
  };
};

test('a command answers with its exit code and both streams', async () => {
  const sandbox = fakeSandbox({
    exitCode: 3,
    lines: () => [
      { stream: 'stdout', data: 'one\n' },
      { stream: 'stderr', data: 'oops\n' },
      { stream: 'stdout', data: 'two\n' },
    ],
  });

  const result = await runInSpace(sandbox, 'some command', { sudo: true, timeoutMs: 5000 });

  assert.deepEqual(result, { exitCode: 3, stdout: 'one\ntwo\n', stderr: 'oops\n' });
  assert.deepEqual(sandbox.seen.params.args, ['-c', 'some command']);
  assert.equal(sandbox.seen.params.sudo, true);
  assert.equal(sandbox.seen.params.detached, true);
  assert.equal(sandbox.seen.killed, null);
});

test('only the last 16 KB of each stream is kept', async () => {
  const sandbox = fakeSandbox({
    lines: function* () {
      for (let i = 0; i < 40; i += 1) yield { stream: 'stdout', data: 'x'.repeat(KB) };
      yield { stream: 'stdout', data: 'the end' };
    },
  });

  const { stdout } = await runInSpace(sandbox, 'build');

  assert.equal(stdout.length, 16 * KB);
  assert.ok(stdout.endsWith('the end'));
});

test('a command that prints without end is stopped instead of filling the memory', async () => {
  const sandbox = fakeSandbox({
    exits: false,
    lines: function* () {
      while (true) yield { stream: 'stdout', data: 'x'.repeat(64 * KB) };
    },
  });

  const { exitCode, stdout, stderr } = await runInSpace(sandbox, 'yes');

  assert.equal(exitCode, 137);
  assert.equal(stdout.length, 16 * KB);
  assert.match(stderr, /printed more than 10 MB/);
  assert.ok(sandbox.seen.read < 11 * KB * KB);
  assert.equal(sandbox.seen.killed, 'SIGKILL');
  assert.equal(sandbox.seen.closed, true);
});

test('waiting for the exit code survives a dropped connection', async () => {
  const sandbox = fakeSandbox({ exitCode: 0, lines: () => [{ stream: 'stdout', data: 'done\n' }] });
  const { runCommand } = sandbox;
  let waits = 0;
  sandbox.runCommand = async (params) => {
    const command = await runCommand(params);
    return {
      ...command,
      wait: async (options) => {
        waits += 1;
        if (waits === 1) throw new Error('fetch failed');
        return command.wait(options);
      },
    };
  };

  assert.deepEqual(await runInSpace(sandbox, 'long job'), { exitCode: 0, stdout: 'done\n', stderr: '' });
  assert.equal(waits, 2);
});

test('leftovers of a command that keep its output open cannot hold the request', async (t) => {
  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  const sandbox = fakeSandbox({ lines: () => [{ stream: 'stdout', data: 'started\n' }], hangs: true, exits: false });

  const running = runInSpace(sandbox, 'server | cat', { timeoutMs: 1000 });
  setTimeout(() => deadline.abort(new Error('Too late')), 50);
  const { exitCode, stdout, stderr } = await running;

  assert.equal(exitCode, 137);
  assert.equal(stdout, 'started\n');
  assert.match(stderr, /passed its time limit/);
  assert.equal(sandbox.seen.killed, 'SIGKILL');
});
