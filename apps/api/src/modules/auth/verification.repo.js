import pg from '../../lib/db.js';

export const recentCodeSends = (email, since) =>
  pg('verification_codes')
    .where('email', email)
    .where('created_at', '>', since)
    .orderBy('created_at', 'desc')
    .select('created_at');

export const insertCode = (code) => pg('verification_codes').insert(code);

export const latestCode = (email) =>
  pg('verification_codes').where('email', email).orderBy('created_at', 'desc').first();

export const countCodeAttempt = async (codeId, maxAttempts) => {
  const [counted] = await pg('verification_codes')
    .where('id', codeId)
    .whereNull('used_at')
    .where('attempts', '<', maxAttempts)
    .update({ attempts: pg.raw('attempts + 1') })
    .returning(['id']);
  return Boolean(counted);
};

export const markCodeUsed = async (codeId) => {
  const [used] = await pg('verification_codes')
    .where('id', codeId)
    .whereNull('used_at')
    .update({ used_at: new Date() })
    .returning(['id', 'airtable_record_id']);
  return used ?? null;
};

export const listFinishedDeliveries = (expiredBefore, limit) =>
  pg('verification_codes')
    .whereNotNull('airtable_record_id')
    .where((query) => query.whereNotNull('used_at').orWhere('created_at', '<', expiredBefore))
    .orderBy('id')
    .limit(limit)
    .select('id', 'airtable_record_id');

export const clearDeliveries = (codeIds) =>
  pg('verification_codes').whereIn('id', codeIds).update({ airtable_record_id: null });

export const deleteCodesBefore = (cutoff) =>
  pg('verification_codes').whereNull('airtable_record_id').where('created_at', '<', cutoff).delete();
