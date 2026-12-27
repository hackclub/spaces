import { Forbidden } from '../../lib/errors.js';
import { isSignInBlocked, isSuspended } from './suspensions.repo.js';

const suspendedError = () => new Forbidden('This account is suspended.', { code: 'account_suspended' });

export const requireNotSuspended = async (userId) => {
  if (await isSuspended(userId)) throw suspendedError();
};

/** @param {{ email: string, hackclubId?: string | null }} identity */
export const requireNotBlocked = async (identity) => {
  if (await isSignInBlocked(identity)) throw suspendedError();
};
