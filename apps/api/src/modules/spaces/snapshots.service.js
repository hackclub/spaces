import pg from '../../lib/db.js';
import { deleteSnapshot, findOrphanSnapshots } from '../../integrations/vercel-sandbox.js';
import { logger } from '../../lib/logger.js';

const DELETES_AT_ONCE = 5;
const DELETE_BUDGET_MS = 200 * 1000;

const templateSnapshotIds = async () =>
  new Set(
    (await pg('space_type_templates').select('snapshot_id')).map((template) => template.snapshot_id).filter(Boolean),
  );

const orphans = async () => findOrphanSnapshots({ keep: await templateSnapshotIds() });

export const countOrphanSnapshots = async () => {
  const found = await orphans();
  return { count: found.length, bytes: found.reduce((total, snapshot) => total + snapshot.sizeBytes, 0) };
};

export const deleteOrphanSnapshots = async ({ budgetMs = DELETE_BUDGET_MS } = {}) => {
  const found = await orphans();
  const started = Date.now();
  let deleted = 0;
  let failed = 0;
  let bytes = 0;

  for (let index = 0; index < found.length && Date.now() - started < budgetMs; index += DELETES_AT_ONCE) {
    const batch = found.slice(index, index + DELETES_AT_ONCE);
    const results = await Promise.allSettled(batch.map((snapshot) => deleteSnapshot(snapshot.id)));
    results.forEach((result, position) => {
      if (result.status === 'fulfilled') {
        deleted++;
        bytes += batch[position].sizeBytes;
      } else {
        failed++;
        logger.error(`Failed to delete orphan snapshot ${batch[position].id}`, { err: result.reason });
      }
    });
  }

  return { deleted, failed, bytes, remaining: found.length - deleted - failed };
};
