import pg from '../../lib/db.js';

export const betaOverrides = async () =>
  new Map((await pg('space_type_settings').select('type', 'beta')).map((row) => [row.type, row.beta]));

export const setTypeBeta = async (type, beta, { codeDefault, userId }) => {
  if (beta === codeDefault) {
    await pg('space_type_settings').where({ type }).delete();
    return;
  }
  await pg('space_type_settings')
    .insert({ type, beta, updated_by: userId, updated_at: pg.fn.now() })
    .onConflict('type')
    .merge();
};
