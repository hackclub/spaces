import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { watchStep } from '../src/lib/slow-steps.js';

const recorder = () => {
  const entries = [];
  const add = (level) => (msg, fields) => entries.push({ level, msg, ...fields });
  return { entries, info: add('info'), warn: add('warn') };
};

test('a quick step logs nothing and passes its result on', async () => {
  const log = recorder();
  assert.equal(await watchStep(log, 'claim', async () => 'done', { slowMs: 50 }), 'done');
  await wait(80);
  assert.deepEqual(log.entries, []);
});

test('a step that never finishes is still logged, with what it was about', async () => {
  const log = recorder();
  watchStep(log, 'find machine', () => new Promise(() => {}), { slowMs: 20, spaceId: 7 });
  await wait(60);
  assert.deepEqual(log.entries, [
    { level: 'warn', msg: 'A step is taking long', step: 'find machine', spaceId: 7, afterMs: 20 },
  ]);
});

test('a slow step also logs how long it took, whether it worked or failed', async () => {
  const log = recorder();
  await watchStep(log, 'stop machine', () => wait(40), { slowMs: 10, spaceId: 7 });
  const failing = async () => {
    await wait(40);
    throw new Error('nope');
  };
  await assert.rejects(watchStep(log, 'stop machine', failing, { slowMs: 10, spaceId: 8 }), { message: 'nope' });
  const ended = log.entries.filter(({ level }) => level === 'info');
  assert.deepEqual(
    ended.map(({ msg, spaceId }) => ({ msg, spaceId })),
    [
      { msg: 'A slow step ended', spaceId: 7 },
      { msg: 'A slow step ended', spaceId: 8 },
    ],
  );
  assert.ok(ended.every(({ tookMs }) => tookMs >= 30));
});
