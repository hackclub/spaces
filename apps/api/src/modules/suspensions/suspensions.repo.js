import pg from '../../lib/db.js';
import { hashToken } from '../../lib/crypto.js';
import { mailboxOf } from '../../lib/validation.js';

const STATE = ['id', 'suspended_at', 'suspended_reason'];

const emailHash = (email) => hashToken(mailboxOf(email));

export const isSuspended = async (userId) =>
  Boolean(await pg('users').where('id', userId).whereNotNull('suspended_at').first('id'));

export const markSuspended = (user, { reason, actorId }) =>
  pg.transaction(async (trx) => {
    const [updated] = await trx('users')
      .where('id', user.id)
      .whereNull('suspended_at')
      .update({ suspended_at: new Date(), suspended_reason: reason, suspended_by: actorId })
      .returning(STATE);
    if (!updated) return null;
    await trx('blocked_sign_ins').insert({
      user_id: user.id,
      hackclub_id: user.hackclub_id,
      email_hash: emailHash(user.email),
      reason,
      blocked_by: actorId,
    });
    return updated;
  });

export const clearSuspension = (userId) =>
  pg.transaction(async (trx) => {
    const [updated] = await trx('users')
      .where('id', userId)
      .whereNotNull('suspended_at')
      .update({ suspended_at: null, suspended_reason: null, suspended_by: null })
      .returning(STATE);
    await trx('blocked_sign_ins').where('user_id', userId).delete();
    return updated ?? null;
  });

const matching = ({ email, hackclubId = null }) =>
  pg('blocked_sign_ins').where((match) => {
    match.where('email_hash', emailHash(email));
    if (hackclubId) match.orWhere('hackclub_id', hackclubId);
  });

/** @param {{ email: string, hackclubId?: string | null }} identity */
export const isSignInBlocked = async (identity) => {
  const blocked = await matching(identity).first('id');
  if (!blocked) return false;
  if (identity.hackclubId) {
    await matching(identity).whereNull('hackclub_id').update({ hackclub_id: identity.hackclubId });
  }
  return true;
};

export const keepBlockAfterDeletion = (userId) =>
  pg('blocked_sign_ins')
    .where('user_id', userId)
    .update({ label: `deleted user #${userId}` });

export const listBlockedSignIns = () =>
  pg('blocked_sign_ins')
    .leftJoin('users', 'users.id', 'blocked_sign_ins.blocked_by')
    .whereNull('blocked_sign_ins.user_id')
    .orderBy('blocked_sign_ins.id', 'desc')
    .select(
      'blocked_sign_ins.id',
      'blocked_sign_ins.label',
      'blocked_sign_ins.reason',
      'blocked_sign_ins.created_at',
      'users.username as blocked_by',
    );

export const deleteBlockedSignIn = async (blockId) => {
  const [removed] = await pg('blocked_sign_ins')
    .where('id', blockId)
    .whereNull('user_id')
    .delete()
    .returning(['id', 'label', 'reason']);
  return removed ?? null;
};
