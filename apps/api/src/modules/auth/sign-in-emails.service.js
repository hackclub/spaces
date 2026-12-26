import { SEND_CODE_TOTAL, SEND_CODE_WINDOW_MS } from '../../lib/http/rate-limit.js';
import { postgresStore } from '../../lib/http/rate-limit-store.js';
import { logger } from '../../lib/logger.js';
import { logAdminAction } from '../admin/admin-log.repo.js';

const NEARLY_USED = 0.8;
const NOBODY = { id: null, email: null };

const sent = postgresStore(`${SEND_CODE_TOTAL.name}:`);
const warnings = postgresStore('send-code-warned:');
warnings.init({ windowMs: SEND_CODE_WINDOW_MS });

const isNearlyUsed = (used, limit) => used >= limit * NEARLY_USED;

export const signInEmailUse = async () => {
  const limit = SEND_CODE_TOTAL.max;
  const now = await sent.get(SEND_CODE_TOTAL.key());
  const used = Math.min(now?.totalHits ?? 0, limit);
  return {
    used,
    limit,
    resets_at: now?.resetTime ?? null,
    nearly_used: isNearlyUsed(used, limit),
  };
};

export const warnWhenNearlyUsed = async ({ used, limit, resetTime }) => {
  if (!isNearlyUsed(used, limit)) return;
  try {
    const { totalHits } = await warnings.increment(resetTime.toISOString());
    if (totalHits === 1) {
      await logAdminAction(NOBODY, 'sign_in_emails.nearly_used', { details: { used, limit } });
    }
  } catch (err) {
    logger.error('Failed to warn that sign-in emails are nearly used up', { err });
  }
};
