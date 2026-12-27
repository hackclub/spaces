import { checkVerification, isVerifiedStatus } from '../../integrations/hackclub-auth.js';
import { insertUser, updateVerificationStatus } from './users.repo.js';
import { requireNotBlocked } from '../suspensions/suspensions.service.js';
import { logger } from '../../lib/logger.js';

export { isVerifiedStatus };

const RECHECK_MS = 60 * 60 * 1000;

export const ensureHackclubVerified = async (user) => {
  if (!user) {
    throw new Error('User is required');
  }

  const current = user.hackclub_verification_status;
  const lastChecked = user.hackclub_last_checked_at;
  if (isVerifiedStatus(current) && lastChecked && Date.now() - new Date(lastChecked).getTime() < RECHECK_MS) {
    return current;
  }

  try {
    const status = await checkVerification(user.email);
    await updateVerificationStatus(user.id, status);
    return status;
  } catch (error) {
    logger.error('Error checking Hack Club verification', { err: error });
    return current || 'unknown';
  }
};

export const createUser = async ({ email, username, usernameChosen = false, hackclub = null, db = undefined }) => {
  await requireNotBlocked({ email, hackclubId: hackclub?.id });
  const [user] = await insertUser(
    {
      email,
      username,
      username_chosen_at: usernameChosen ? new Date() : null,
      ...(hackclub
        ? {
            hackclub_id: hackclub.id,
            hackclub_verification_status: hackclub.verificationStatus,
            hackclub_linked_at: new Date(),
          }
        : {}),
    },
    db,
  );
  return user;
};
