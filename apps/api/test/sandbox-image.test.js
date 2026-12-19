import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const created = [];
mock.module('@vercel/sandbox', {
  exports: {
    Sandbox: { create: async (params) => created.push(params) },
    Snapshot: {},
  },
});

const { SANDBOX_IMAGE, createSandbox } = await import('../src/integrations/vercel-sandbox.js');

test('a sandbox boots from the default image, a given image, or a snapshot', async () => {
  await createSandbox('space-a', { region: 'iad1' });
  await createSandbox('space-b', { region: 'iad1', image: 'code-server:4.146.0' });
  await createSandbox('space-c', { region: 'iad1', snapshotId: 'snap_1', image: 'code-server:4.146.0' });
  assert.equal(created[0].image, SANDBOX_IMAGE);
  assert.equal(created[1].image, 'code-server:4.146.0');
  assert.equal(created[2].image, undefined);
  assert.deepEqual(created[2].source, { type: 'snapshot', snapshotId: 'snap_1' });
});
