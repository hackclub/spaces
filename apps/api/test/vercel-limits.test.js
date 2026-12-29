import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sandbox, Snapshot } from '@vercel/sandbox';
import {
  buildTemplateSnapshot,
  createSandbox,
  deleteSandbox,
  deleteSnapshot,
  findSandbox,
  listRunningSandboxes,
  runInSpace,
  runStartupScript,
  setUpEditor,
  stopAndMeasure,
  STOP_LIMIT_MS,
} from '../src/integrations/vercel-sandbox.js';
import { runWithin } from '../src/lib/deadline.js';
import { finished } from './support/commands.js';
import { neverAnswers, speedUpLimits, stopsHalfway } from './support/limits.js';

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

const hangingLogs = ({ signal }) =>
  Object.assign(
    (async function* () {
      yield { stream: 'stdout', data: 'done\n' };
      await neverAnswers({ signal });
    })(),
    { close: () => {} },
  );

test('a command that gets no answer when it is started is given up after 45 seconds', async (t) => {
  const limits = speedUpLimits(t);
  await assert.rejects(runInSpace({ runCommand: neverAnswers }, 'true', { timeoutMs: 300000 }), {
    name: 'TimeoutError',
  });
  assert.ok(limits.includes(45000));
});

test('a finished command whose output never ends is given up on, even when stopping it gets no answer', async (t) => {
  const limits = speedUpLimits(t);
  const command = {
    ...finished(),
    logs: hangingLogs,
    kill: (signal, options) => neverAnswers({ signal: options?.abortSignal }),
  };
  const startedAt = Date.now();
  await assert.rejects(runInSpace({ runCommand: async () => command }, 'true', { timeoutMs: 300000 }), {
    name: 'TimeoutError',
  });
  assert.ok(limits.includes(30000));
  assert.ok(Date.now() - startedAt < 3000);
});

test('asking how a command ended is asked again when its output is over and no answer comes', async (t) => {
  speedUpLimits(t);
  let asked = 0;
  const command = {
    ...finished({ stdout: 'hi\n' }),
    wait: (options) => (++asked === 1 ? neverAnswers(options) : Promise.resolve({ exitCode: 4 })),
  };
  const result = await runInSpace({ runCommand: async () => command }, 'true', { timeoutMs: 300000 });
  assert.deepEqual([result.exitCode, result.stdout, asked], [4, 'hi\n', 2]);
});

test('starting something in the background does not wait forever', async (t) => {
  const limits = speedUpLimits(t);
  await runStartupScript({ runCommand: neverAnswers });
  await setUpEditor({ runCommand: neverAnswers });
  assert.deepEqual(limits, [45000, 45000]);
});

test('an answer that stops halfway counts as no answer', async (t) => {
  speedUpLimits(t);
  t.mock.method(Sandbox, 'get', stopsHalfway);
  t.mock.method(Sandbox, 'create', stopsHalfway);
  const noAnswer = { name: 'TimeoutError' };
  await assert.rejects(findSandbox('space-a'), noAnswer);
  await assert.rejects(createSandbox('space-a', { region: 'fra1' }), noAnswer);
  await assert.rejects(runInSpace({ runCommand: stopsHalfway }, 'true', { timeoutMs: 300000 }), noAnswer);
  await assert.rejects(deleteSandbox({ delete: stopsHalfway }), noAnswer);
  await assert.rejects(stopAndMeasure({ stop: stopsHalfway }, {}, { limitMs: STOP_LIMIT_MS }), noAnswer);
});

test('nothing asked inside a deadline outlives it', async (t) => {
  speedUpLimits(t);
  const get = t.mock.method(Sandbox, 'get', neverAnswers);
  let later;
  await assert.rejects(
    runWithin(2000, async () => {
      later = findSandbox('space-a');
      await later;
    }),
    { name: 'TimeoutError' },
  );
  await assert.rejects(later, { name: 'TimeoutError' });
  assert.ok(get.mock.calls.every((call) => call.arguments[0].signal.aborted));
});

const templateMachine = (t, fields = {}) => {
  const machine = {
    runCommand: async () => finished({ stdout: '{}' }),
    snapshot: async () => ({ snapshotId: 'snap_new', sizeBytes: 5 }),
    delete: t.mock.fn(async () => {}),
    ...fields,
  };
  const create = t.mock.method(Sandbox, 'create', async () => machine);
  return { machine, create };
};

const buildKicad = () => buildTemplateSnapshot('kicad', { image: 'kicad:1', build: null, vcpus: 4 }, 'fra1');
const NOT_REBUILT = { status: 503, message: /took too long, so the kicad template in fra1 was not rebuilt/ };

test('a template build that goes well removes its machine and gives the saved copy', async (t) => {
  const { machine } = templateMachine(t);
  assert.deepEqual(await buildKicad(), { snapshotId: 'snap_new', sizeBytes: 5, version: null });
  assert.equal(machine.delete.mock.callCount(), 1);
});

test('a template machine that gets no answer is asked for once more', async (t) => {
  speedUpLimits(t);
  const { machine } = templateMachine(t);
  t.mock.method(Sandbox, 'get', async () => {
    throw Object.assign(new Error('Not found'), { response: { status: 404 } });
  });
  let tries = 0;
  t.mock.method(Sandbox, 'create', (options) => (++tries === 1 ? neverAnswers(options) : Promise.resolve(machine)));
  assert.equal((await buildKicad()).snapshotId, 'snap_new');
  assert.equal(tries, 2);
});

for (const [step, fields] of [
  ['command', { runCommand: neverAnswers }],
  ['saved copy', { snapshot: neverAnswers }],
  ['half a saved copy', { snapshot: stopsHalfway }],
]) {
  test(`a template build whose ${step} never comes is given up on and its machine removed`, async (t) => {
    const limits = speedUpLimits(t);
    const { machine } = templateMachine(t, fields);
    await assert.rejects(buildKicad(), NOT_REBUILT);
    assert.equal(machine.delete.mock.callCount(), 1);
    assert.ok(limits.includes(270000));
  });
}

test('a template build and its clean-up end before the function does, even when nothing answers', async (t) => {
  const limits = speedUpLimits(t);
  templateMachine(t, { snapshot: neverAnswers, delete: neverAnswers });
  const startedAt = Date.now();
  await assert.rejects(buildKicad(), NOT_REBUILT);
  assert.ok(Date.now() - startedAt < 300000 / 200 + 500);
  assert.ok(limits.includes(15000));
});

test('removing an old template copy does not wait forever', async (t) => {
  const limits = speedUpLimits(t);
  const get = t.mock.method(Snapshot, 'get', neverAnswers);
  await assert.rejects(deleteSnapshot('snap_old'), { name: 'TimeoutError' });
  get.mock.mockImplementation(async () => ({ delete: neverAnswers }));
  await assert.rejects(deleteSnapshot('snap_old'), { name: 'TimeoutError' });
  assert.deepEqual(limits, [15000, 15000]);
});
