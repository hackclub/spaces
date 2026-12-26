import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { finished } from './support/commands.js';
import { readSpaceActivity } from '../src/integrations/vercel-sandbox.js';
import { withDeadline } from '../src/modules/spaces/auto-stop.service.js';

const now = Date.parse('2026-12-17T12:00:00Z');

const localSandbox = (file) => {
  const calls = [];
  return {
    calls,
    runCommand: async (params) => {
      calls.push(params);
      const result = spawnSync(params.cmd, params.args, {
        env: { ...process.env, ...params.env, FILE: file },
        encoding: 'utf8',
        timeout: 10000,
      });
      return finished({ exitCode: result.status, stdout: result.stdout });
    },
  };
};

const hasBash = spawnSync('bash', ['-c', 'command -v timeout && command -v head'], { encoding: 'utf8' }).status === 0;
const hasFifo = hasBash && spawnSync('bash', ['-c', 'command -v mkfifo'], { encoding: 'utf8' }).status === 0;
const tempFile = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-activity-read-')), name);

test('the activity read is bounded in time on both sides', async () => {
  const sandbox = localSandbox('/nonexistent');
  await readSpaceActivity(sandbox, { now });
  const [call] = sandbox.calls;
  assert.ok(call.timeoutMs > 0 && call.timeoutMs <= 15000);
  assert.ok(call.signal instanceof AbortSignal);
  assert.match(call.args.at(-1), /timeout 5 head -c 4096/);
});

test('activity times in the future count as now', { skip: !hasBash }, async () => {
  const file = tempFile('activity.json');
  fs.writeFileSync(file, JSON.stringify({ startedAt: now - 1000, lastInput: now + 86400000, lastBusy: 'x' }));
  assert.deepEqual(await readSpaceActivity(localSandbox(file), { now }), {
    startedAt: now - 1000,
    lastInput: now,
    lastBusy: 0,
    ping: null,
    updateReady: false,
  });
});

test('only a literal true marks an update as ready', { skip: !hasBash }, async () => {
  const readyIn = async (updateReady) => {
    const file = tempFile('activity.json');
    fs.writeFileSync(file, JSON.stringify({ startedAt: 1, lastInput: 2, lastBusy: 3, updateReady }));
    return (await readSpaceActivity(localSandbox(file), { now })).updateReady;
  };
  assert.equal(await readyIn(true), true);
  assert.equal(await readyIn('true'), false);
  assert.equal(await readyIn(1), false);
});

test('only a fresh, plausible ping is taken from the activity file', { skip: !hasBash }, async () => {
  const pingIn = async (ping) => {
    const file = tempFile('activity.json');
    fs.writeFileSync(file, JSON.stringify({ startedAt: 1, lastInput: 2, lastBusy: 3, ping }));
    return (await readSpaceActivity(localSandbox(file), { now })).ping;
  };
  assert.deepEqual(await pingIn({ ms: 123.4, at: now - 60000, count: 9 }), { ms: 123 });
  assert.equal(await pingIn({ ms: 123, at: now - 7 * 60000 }), null);
  assert.equal(await pingIn({ ms: 123, at: now + 10 * 60000 }), null);
  assert.equal(await pingIn({ ms: 999999, at: now }), null);
  assert.equal(await pingIn({ ms: '50', at: now }), null);
  assert.equal(await pingIn('fast'), null);
});

test('a symlink instead of the activity file is not followed', { skip: !hasBash }, async () => {
  const target = tempFile('real.json');
  fs.writeFileSync(target, JSON.stringify({ startedAt: 1, lastInput: 2, lastBusy: 3 }));
  const link = `${target}.link`;
  try {
    fs.symlinkSync(target, link);
  } catch {
    return;
  }
  assert.equal(await readSpaceActivity(localSandbox(link), { now }), null);
});

test('a huge activity file is cut off instead of read whole', { skip: !hasBash }, async () => {
  const file = tempFile('activity.json');
  fs.writeFileSync(file, `{"startedAt": 1, "pad": "${'x'.repeat(1024 * 1024)}"}`);
  const sandbox = localSandbox(file);
  assert.equal(await readSpaceActivity(sandbox, { now }), null);
});

test('a space that answers without end cannot fill the memory', async () => {
  let read = 0;
  let killed = false;
  const flooding = {
    runCommand: async () => ({
      logs: () =>
        Object.assign(
          (async function* () {
            while (true) {
              read += 64 * 1024;
              yield { stream: 'stdout', data: 'x'.repeat(64 * 1024) };
            }
          })(),
          { close: () => {} },
        ),
      wait: () => new Promise(() => {}),
      kill: async () => (killed = true),
    }),
  };
  assert.equal(await readSpaceActivity(flooding, { now }), null);
  assert.ok(read < 11 * 1024 * 1024);
  assert.ok(killed);
});

test('a pipe in place of the activity file does not hang the read', { skip: !hasFifo }, async () => {
  const fifo = tempFile('activity.json');
  spawnSync('mkfifo', [fifo]);
  const started = Date.now();
  assert.equal(await readSpaceActivity(localSandbox(fifo), { now }), null);
  assert.ok(Date.now() - started < 3000);
});

test('a check that never finishes is given up after its deadline', async () => {
  const started = Date.now();
  assert.equal(await withDeadline(new Promise(() => {}), 50), null);
  assert.ok(Date.now() - started < 1000);
  assert.equal(await withDeadline(Promise.reject(new Error('nope')), 50), null);
  assert.equal(await withDeadline(Promise.resolve('done'), 50), 'done');
});
