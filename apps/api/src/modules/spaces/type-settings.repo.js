import pg from '../../lib/db.js';

export const betaOverrides = async () =>
  new Map(
    (await pg('space_type_settings').whereNotNull('beta').select('type', 'beta')).map((row) => [row.type, row.beta]),
  );

const dropEmpty = (type) =>
  pg('space_type_settings')
    .where({ type })
    .whereNull('beta')
    .where((query) => query.whereNull('prebuilt_image').orWhere('prebuilt_image', false))
    .delete();

export const setTypeBeta = async (type, beta, { codeDefault, userId }) => {
  await pg('space_type_settings')
    .insert({ type, beta: beta === codeDefault ? null : beta, updated_by: userId, updated_at: pg.fn.now() })
    .onConflict('type')
    .merge(['beta', 'updated_by', 'updated_at']);
  await dropEmpty(type);
};

export const prebuiltImageTypes = async () =>
  new Set((await pg('space_type_settings').where('prebuilt_image', true).pluck('type')).map(String));

export const usesPrebuiltImage = async (type) =>
  Boolean(await pg('space_type_settings').where({ type, prebuilt_image: true }).first());

export const setTypePrebuiltImage = async (type, enabled, { userId }) => {
  await pg('space_type_settings')
    .insert({ type, prebuilt_image: enabled, updated_by: userId, updated_at: pg.fn.now() })
    .onConflict('type')
    .merge(['prebuilt_image', 'updated_by', 'updated_at']);
  await dropEmpty(type);
};
