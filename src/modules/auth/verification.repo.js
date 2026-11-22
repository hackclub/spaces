import pg from '../../lib/db.js';

export const recentCodeSends = (email, since) => pg('verification_codes')
  .where('email', email)
  .where('created_at', '>', since)
  .orderBy('created_at', 'desc')
  .select('created_at');

export const insertCode = (code) => pg('verification_codes').insert(code);

export const latestCode = (email) => pg('verification_codes')
  .where('email', email)
  .orderBy('created_at', 'desc')
  .first();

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
    .returning(['id']);
  return Boolean(used);
};
