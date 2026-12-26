import pg from '../../lib/db.js';
import { listStoredSizes } from '../../integrations/vercel-sandbox.js';
import { Forbidden } from '../../lib/errors.js';

const GB = 1024 ** 3;

export const storedBytesUpdate = (bytes) => (bytes === null ? {} : { stored_bytes: bytes });

export const requireStorageRoom = async (trx, user) => {
  const { bytes } = await trx('spaces')
    .where('user_id', user.id)
    .first(trx.raw('coalesce(sum(stored_bytes), 0)::float8 as bytes'));
  if (bytes < user.max_storage_gb * GB) return;
  throw new Forbidden(
    `Your spaces use ${Math.round(bytes / GB)} GB of storage, and you can have ${user.max_storage_gb} GB. Delete a space to make a new one.`,
    { code: 'storage_limit' },
  );
};

export const syncStoredSizes = async () => {
  const sizes = await listStoredSizes();
  const { rowCount } = await pg.raw(
    `update spaces set stored_bytes = sizes.bytes
     from (select unnest(?::text[]) as name, unnest(?::bigint[]) as bytes) sizes
     where spaces.sandbox_name = sizes.name
       and spaces.drive_name is null
       and spaces.stored_bytes is distinct from sizes.bytes`,
    [[...sizes.keys()], [...sizes.values()]],
  );
  return { checked: sizes.size, updated: rowCount };
};
