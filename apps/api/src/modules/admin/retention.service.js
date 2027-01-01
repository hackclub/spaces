import pg from '../../lib/db.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const RETENTION_DAYS = {
  logins: 365,
  spaceRuns: 365,
  deletedSpaces: 365,
  spaceMeasurements: 90,
  adminActions: 730,
  userNotes: 730,
};

const before = (days) => new Date(Date.now() - days * DAY_MS);

export const pseudonymizeAuditTrail = async (user) => {
  const label = `deleted user #${user.id}`;
  await pg('admin_actions').where('actor_id', user.id).update({ actor_email: label });
  await pg('admin_actions').where('target_user_id', user.id).update({ target_email: label, target_space_name: null });
  await pg('admin_actions')
    .whereNull('target_user_id')
    .whereRaw('lower(target_email) = ?', [user.email?.trim().toLowerCase() ?? null])
    .update({ target_email: label });
  await pg('admin_actions')
    .whereIn('target_space_id', pg('deleted_spaces').where('user_id', user.id).select('space_id'))
    .update({ target_space_name: null });
};

const forgetDeletedSpaces = async () => {
  const expired = pg('deleted_spaces').where('deleted_at', '<', before(RETENTION_DAYS.deletedSpaces));
  await pg('admin_actions')
    .whereNull('target_user_id')
    .whereIn('target_space_id', expired.clone().select('space_id'))
    .update({ target_space_name: null });
  return expired.delete();
};

export const applyRetention = async () => ({
  logins: await pg('logins').where('created_at', '<', before(RETENTION_DAYS.logins)).delete(),
  spaceRuns: await pg('space_runs')
    .whereNotNull('stopped_at')
    .where('stopped_at', '<', before(RETENTION_DAYS.spaceRuns))
    .delete(),
  deletedSpaces: await forgetDeletedSpaces(),
  spaceMeasurements: await pg('space_measurements')
    .where('created_at', '<', before(RETENTION_DAYS.spaceMeasurements))
    .delete(),
  adminActions: await pg('admin_actions').where('created_at', '<', before(RETENTION_DAYS.adminActions)).delete(),
  userNotes: await pg('user_notes').where('created_at', '<', before(RETENTION_DAYS.userNotes)).delete(),
});
