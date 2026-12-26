import pg from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { logAdminAction } from '../admin/admin-log.repo.js';
import { isStaffRole } from './permissions.service.js';
import { deleteInvites, listInvitesWithGranters } from './roles.repo.js';

const NOBODY = { id: null, email: null };

const canStillGive = (invite) => invite.granter_is_superadmin || (invite.granter_has_grant && !isStaffRole(invite));

const roleNames = (invites) => invites.map((invite) => invite.role_name);

const cancel = async (actor, invites, db) => {
  await deleteInvites(
    invites.map((invite) => invite.id),
    db,
  );
  for (const [email, waiting] of Map.groupBy(invites, (invite) => invite.email)) {
    await logAdminAction(actor, 'user.roles', {
      targetUser: { id: null, email },
      details: { added: [], removed: roleNames(waiting), waiting_for_login: true },
      reason: 'The person who promised this can no longer give it',
      db,
    });
  }
};

export const cancelLostInvites = (actor) =>
  pg.transaction(async (trx) => {
    const lost = (await listInvitesWithGranters({}, trx)).filter((invite) => !canStillGive(invite));
    if (lost.length) await cancel(actor, lost, trx);
  });

export const applyRoleInvites = async (userId, { staffRoles }) => {
  try {
    const user = await pg('users').where('id', userId).first('id', 'email');
    if (!user?.email) return;
    await pg.transaction(async (trx) => {
      const waiting = await listInvitesWithGranters({ 'role_invites.email': user.email.trim().toLowerCase() }, trx);
      const invites = waiting.filter((invite) => staffRoles || !isStaffRole(invite));
      if (!invites.length) return;
      const lost = invites.filter((invite) => !canStillGive(invite));
      if (lost.length) await cancel(NOBODY, lost, trx);

      const allowed = invites.filter((invite) => canStillGive(invite) && invite.granted_by !== user.id);
      if (allowed.length) {
        await trx('user_roles')
          .insert(allowed.map((invite) => ({ user_id: user.id, role_id: invite.role_id })))
          .onConflict(['user_id', 'role_id'])
          .ignore();
      }
      await deleteInvites(
        invites.map((invite) => invite.id),
        trx,
      );
      for (const [id, given] of Map.groupBy(allowed, (invite) => invite.granted_by)) {
        await logAdminAction({ id, email: given[0].granter_email }, 'user.roles', {
          targetUser: user,
          details: { added: roleNames(given), removed: [] },
          reason: 'Promised earlier, given when they signed in',
          db: trx,
        });
      }
    });
  } catch (err) {
    logger.error('Failed to apply roles waiting for this email', { err });
  }
};
