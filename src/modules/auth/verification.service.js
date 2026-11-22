import crypto from 'crypto';
import { createRecord, findRecord } from '../../integrations/airtable.js';
import { TooManyRequests } from '../../lib/errors.js';
import { recentCodeSends, insertCode, latestCode, countCodeAttempt, markCodeUsed } from './verification.repo.js';

const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const SEND_COOLDOWN_MS = 60 * 1000;
const MAX_SENDS_PER_HOUR = 5;

const normalizeCodeEmail = (email) => String(email || '').trim().toLowerCase();

export const sendEmail = async (email) => {
  const normalized = normalizeCodeEmail(email);

  const recentSends = await recentCodeSends(normalized, new Date(Date.now() - 60 * 60 * 1000));

  const lastSent = recentSends[0] ? new Date(recentSends[0].created_at).getTime() : 0;
  if (recentSends.length >= MAX_SENDS_PER_HOUR || Date.now() - lastSent < SEND_COOLDOWN_MS) {
    throw new TooManyRequests('Too many verification codes requested. Please wait a minute and try again.');
  }

  const code = crypto.randomInt(100000, 1000000);
  const record = await createRecord('Spaces Emails', {
    email: normalized,
    code
  });

  await insertCode({
    email: normalized,
    airtable_record_id: record.id
  });

  return {
    success: true,
    email: normalized
  };
};

export const verifyCode = async (email, codeToCheck) => {
  const normalized = normalizeCodeEmail(email);

  const latest = await latestCode(normalized);

  if (!latest || latest.used_at || Date.now() - new Date(latest.created_at).getTime() > CODE_TTL_MS) {
    return null;
  }

  if (!(await countCodeAttempt(latest.id, MAX_ATTEMPTS))) {
    return null;
  }

  const record = await findRecord('Spaces Emails', latest.airtable_record_id);
  if (String(record.fields.code) !== String(codeToCheck)) {
    return null;
  }

  return latest.id;
};

export const consumeCode = async (codeId) => {
  if (!codeId) return false;
  return markCodeUsed(codeId);
};

export const checkEmail = async (email, codeToCheck) => consumeCode(await verifyCode(email, codeToCheck));
