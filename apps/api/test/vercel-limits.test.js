import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sandbox } from '@vercel/sandbox';
import {
  findSandbox,
  listRunningSandboxes,
  stopAndMeasure,
  STOP_LIMIT_MS,
} from '../src/integrations/vercel-sandbox.js';
import { neverAnswers, speedUpLimits } from './support/limits.js';

test('a machine lookup without an answer is given up after 10 seconds and tried once more', async (t) => {
  const limits = speedUpLimits(t);
  let tries = 0;
  t.mock.method(Sandbox, 'get', (options) => {
    tries++;
    return tries === 1 ? neverAnswers(options) : Promise.resolve({ name: options.name });
  });
  assert.deepEqual(await findSandbox('space-a'), { name: 'space-a' });
  assert.equal(tries, 2);
  assert.deepEqual(limits, [10000, 10000]);
});

test('a lookup that never gets an answer fails instead of saying there is no machine', async (t) => {
  speedUpLimits(t);
  const get = t.mock.method(Sandbox, 'get', neverAnswers);
  await assert.rejects(findSandbox('space-a'), { name: 'TimeoutError' });
  assert.equal(get.mock.callCount(), 2);
});

test('only a lookup that ran out of time is tried again', async (t) => {
  const failing = t.mock.method(Sandbox, 'get', async () => {
    throw new Error('Bad gateway');
  });
  await assert.rejects(findSandbox('space-a'), { message: 'Bad gateway' });
  assert.equal(failing.mock.callCount(), 1);

  const missing = t.mock.method(Sandbox, 'get', async () => {
    throw Object.assign(new Error('Not found'), { response: { status: 404 } });
  });
  assert.equal(await findSandbox('space-a'), null);
  assert.equal(missing.mock.callCount(), 1);
});

test('listing the running machines has 20 seconds for all pages together', async (t) => {
  const limits = speedUpLimits(t);
  t.mock.method(Sandbox, 'list', async (options) => ({
    async *[Symbol.asyncIterator]() {
      yield { name: 'first-page', status: 'running', tags: { app: 'spaces' }, statusUpdatedAt: Date.now() };
      await neverAnswers(options);
    },
  }));
  await assert.rejects(listRunningSandboxes(), { name: 'TimeoutError' });
  assert.deepEqual(limits, [20000]);
});

test('a stop only has a time limit when it is given one', async (t) => {
  const limits = speedUpLimits(t);
  const stopped = { stop: async (options) => ({ snapshot: { sizeBytes: options?.signal ? 1 : 2 } }) };
  assert.equal((await stopAndMeasure(stopped, {})).bytes, 2);
  assert.deepEqual(limits, []);
  assert.equal((await stopAndMeasure(stopped, {}, { limitMs: STOP_LIMIT_MS })).bytes, 1);
  await assert.rejects(stopAndMeasure({ stop: neverAnswers }, {}, { limitMs: STOP_LIMIT_MS }), {
    name: 'TimeoutError',
  });
  assert.deepEqual(limits, [STOP_LIMIT_MS, STOP_LIMIT_MS]);
});
