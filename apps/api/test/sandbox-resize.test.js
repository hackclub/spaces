import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchVcpus } from '../src/integrations/vercel-sandbox.js';
import { spaceConfigs } from '../src/modules/spaces/catalog.js';

const fakeSandbox = (vcpus, { fails = false } = {}) => {
  const updates = [];
  return {
    name: 'space-test',
    vcpus,
    updates,
    update: async (params) => {
      if (fails) throw new Error('nope');
      updates.push(params);
    },
  };
};

test('a stopped sandbox with the wrong size is resized before it starts', async () => {
  const sandbox = fakeSandbox(2);
  assert.equal(await matchVcpus(sandbox, 4), true);
  assert.deepEqual(sandbox.updates, [{ resources: { vcpus: 4 } }]);
});

test('a sandbox that already has the right size is left alone', async () => {
  const sandbox = fakeSandbox(4);
  assert.equal(await matchVcpus(sandbox, 4), false);
  assert.deepEqual(sandbox.updates, []);
});

test('a failed resize does not stop the space from starting', async () => {
  assert.equal(await matchVcpus(fakeSandbox(2, { fails: true }), 4), false);
});

test('Blender spaces get 4 vCPUs', () => {
  assert.equal(spaceConfigs.blender.vcpus, 4);
});

test('KiCad spaces get 4 vCPUs', () => {
  assert.equal(spaceConfigs.kicad.vcpus, 4);
});
