import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-19T12:00:00Z');

const sandboxes = [{ name: 'space-a', currentSnapshotId: 'snap_current' }, { name: 'space-b' }];
const snapshots = [
  { id: 'snap_current', status: 'created', sizeBytes: 10, createdAt: now - 9 * DAY, parentId: 'snap_base' },
  { id: 'snap_base', status: 'created', sizeBytes: 20, createdAt: now - 30 * DAY, parentId: 'snap_root' },
  { id: 'snap_root', status: 'created', sizeBytes: 30, createdAt: now - 60 * DAY },
  { id: 'snap_template', status: 'created', sizeBytes: 40, createdAt: now - 3 * DAY },
  { id: 'snap_deleted_space', status: 'created', sizeBytes: 50, createdAt: now - 5 * DAY },
  { id: 'snap_fresh', status: 'created', sizeBytes: 60, createdAt: now - 60 * 60 * 1000 },
  { id: 'snap_gone', status: 'deleted', sizeBytes: 70, createdAt: now - 5 * DAY },
  { id: 'snap_failed', status: 'failed', sizeBytes: 0, createdAt: now - 5 * DAY },
];

const listed = (items) => async () => ({ toArray: async () => items });
mock.module('@vercel/sandbox', {
  exports: { Sandbox: { list: listed(sandboxes) }, Snapshot: { list: listed(snapshots) } },
});

const { findOrphanSnapshots } = await import('../src/integrations/vercel-sandbox.js');

test('only stored snapshots nothing uses, older than a day, count as orphans', async () => {
  const orphans = await findOrphanSnapshots({ keep: new Set(['snap_template']), now });
  assert.deepEqual(
    orphans.map((snapshot) => snapshot.id),
    ['snap_deleted_space'],
  );
});

test('a template snapshot is an orphan only when the caller forgets to keep it', async () => {
  const orphans = await findOrphanSnapshots({ now });
  assert.deepEqual(
    orphans.map((snapshot) => snapshot.id),
    ['snap_template', 'snap_deleted_space'],
  );
});
