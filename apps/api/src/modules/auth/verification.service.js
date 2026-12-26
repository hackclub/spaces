import crypto from 'crypto';
import { createRecord, deleteRecords } from '../../integrations/airtable.js';
import { config } from '../../lib/config.js';
import { safeEqual } from '../../lib/crypto.js';
import { TooManyRequests } from '../../lib/errors.js';
import {
  recentCodeSends,
  insertCode,
  latestCode,
  countCodeAttempt,
  markCodeUsed,
  listFinishedDeliveries,
  clearDeliveries,
  deleteCodesBefore,
} from './verification.repo.js';
import { logger } from '../../lib/logger.js';

const AIRTABLE_TABLE = 'Spaces Emails';
const CODE_TTL_MS = 5 * 60 * 1000;
const CODE_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const SEND_COOLDOWN_MS = 60 * 1000;
const MAX_SENDS_PER_HOUR = 5;
const PURGE_BATCH = 100;

const normalizeCodeEmail = (email) =>
  String(email || '')
    .trim()
    .toLowerCase();

const hashCode = (email, code) =>
  crypto
    .createHmac('sha256', config.verificationCodePepper || 'spaces-verification-code')
    .update(`${email}:${code}`)
    .digest('hex');

const forgetDeliveries = async (codes) => {
  if (!codes.length) return 0;
  try {
    await deleteRecords(
      AIRTABLE_TABLE,
      codes.map((code) => code.airtable_record_id),
    );
    await clearDeliveries(codes.map((code) => code.id));
    return codes.length;
  } catch (error) {
    logger.error('Failed to delete verification emails from Airtable', { err: error });
    return 0;
  }
};

export const sendEmail = async (email) => {
  const normalized = normalizeCodeEmail(email);

  const recentSends = await recentCodeSends(normalized, new Date(Date.now() - 60 * 60 * 1000));

  const lastSent = recentSends[0] ? new Date(recentSends[0].created_at).getTime() : 0;
  if (recentSends.length >= MAX_SENDS_PER_HOUR || Date.now() - lastSent < SEND_COOLDOWN_MS) {
    throw new TooManyRequests('Too many verification codes requested. Please wait a minute and try again.');
  }

  const code = crypto.randomInt(100000, 1000000);
  const record = await createRecord(AIRTABLE_TABLE, {
    email: normalized,
    code,
  });

  await insertCode({
    email: normalized,
    code_hash: hashCode(normalized, code),
    airtable_record_id: record.id,
  });

  return {
    success: true,
    email: normalized,
  };
};

export const verifyCode = async (email, codeToCheck) => {
  const normalized = normalizeCodeEmail(email);

  const latest = await latestCode(normalized);

  if (!latest?.code_hash || latest.used_at || Date.now() - new Date(latest.created_at).getTime() > CODE_TTL_MS) {
    return null;
  }

  if (!(await countCodeAttempt(latest.id, MAX_ATTEMPTS))) {
    return null;
  }

  if (!safeEqual(latest.code_hash, hashCode(normalized, String(codeToCheck)))) {
    return null;
  }

  return latest.id;
};

export const consumeCode = async (codeId) => {
  if (!codeId) return false;
  const used = await markCodeUsed(codeId);
  if (!used) return false;
  if (used.airtable_record_id) {
    await forgetDeliveries([used]);
  }
  return true;
};

export const purgeVerificationCodes = async () => {
  const finished = await listFinishedDeliveries(new Date(Date.now() - CODE_TTL_MS), PURGE_BATCH);
  const emailsDeleted = await forgetDeliveries(finished);
  const codesDeleted = await deleteCodesBefore(new Date(Date.now() - CODE_RETENTION_MS));
  return { emailsDeleted, codesDeleted };
};
