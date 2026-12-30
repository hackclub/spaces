import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import {
  AVERAGE_COMMAND,
  newStepTimes,
  recordTimesIn,
  stepsInMs,
  timeCommand,
  timeStep,
} from '../src/lib/step-times.js';
import { watchSteps } from '../src/lib/slow-steps.js';

const silent = { info: () => {}, warn: () => {} };

const about = (actual, expected) =>
  assert.ok(actual >= expected - 5 && actual < expected + 150, `${actual} ms is not about ${expected} ms`);

test('steps inside other steps and steps side by side each get their own time', async () => {
  const steps = watchSteps(silent, {});
  const result = await steps.run('set up', async () => {
    await Promise.all([timeStep('install editor', () => wait(60)), timeStep('copy repo', () => wait(20))]);
    return 'ready';
  });
  await steps.run('sign in', () => wait(10));

  assert.equal(result, 'ready');
  const times = stepsInMs(steps.times);
  assert.deepEqual(Object.keys(times).sort(), ['copy repo', 'install editor', 'set up', 'sign in']);
  about(times['set up'], 60);
  about(times['install editor'], 60);
  about(times['copy repo'], 20);
});

test('a step that runs twice adds up, and a failed step keeps its time and its error', async () => {
  const steps = watchSteps(silent, {});
  await steps.run('wait for app', () => wait(20));
  const failing = steps.run('wait for app', async () => {
    await wait(20);
    throw new Error('nope');
  });
  await assert.rejects(failing, { message: 'nope' });
  about(stepsInMs(steps.times)['wait for app'], 40);
});

test('commands are recorded as one average', async () => {
  const times = newStepTimes();
  await recordTimesIn(times, async () => {
    await timeCommand(() => wait(20));
    await timeCommand(() => wait(60));
  });
  about(stepsInMs(times)[AVERAGE_COMMAND], 40);
});

test('two spaces starting at once keep separate times', async () => {
  const [one, two] = [watchSteps(silent, {}), watchSteps(silent, {})];
  await Promise.all([
    one.run('start app', () => timeStep('install editor', () => wait(10))),
    two.run('start app', () => timeStep('copy repo', () => wait(10))),
  ]);
  assert.deepEqual(Object.keys(stepsInMs(one.times)).sort(), ['install editor', 'start app']);
  assert.deepEqual(Object.keys(stepsInMs(two.times)).sort(), ['copy repo', 'start app']);
});

test('timing outside a create or start changes nothing', async () => {
  assert.equal(await timeStep('install editor', () => 'done'), 'done');
  assert.equal(await timeCommand(() => 'sent'), 'sent');
});
