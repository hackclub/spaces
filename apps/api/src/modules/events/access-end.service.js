import pg from '../../lib/db.js';
import { config } from '../../lib/config.js';
import { hashToken, randomHex } from '../../lib/crypto.js';
import { Conflict, NotFound } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { createRecord, deleteRecords } from '../../integrations/airtable.js';
import { findUserById } from '../users/users.repo.js';
import { listRunningSpacesOf } from '../spaces/spaces.repo.js';
import { adminDeleteSpace, adminStopSpace } from '../spaces/lifecycle.service.js';
import { spaceAccess } from '../spaces/access.service.js';
import { configFor } from '../spaces/catalog.js';
import { GRACE_MS } from './events.service.js';
import { pseudonymizeAuditTrail } from '../admin/retention.service.js';

export const NOTICES_TABLE = 'Spaces Notices';
const DAY_MS = 24 * 60 * 60 * 1000;
export const CLAIM_DAYS = 14;
export const DELETE_DAYS = 30;

const log = logger.child({ job: 'event-access-end' });

const longDate = (value) =>
  new Date(value).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const candidates = async () =>
  (
    await pg.raw('select user_id from event_attendees union select user_id from event_access_endings order by user_id')
  ).rows.map((row) => row.user_id);

const hasRole = async (userId) => Boolean(await pg('user_roles').where('user_id', userId).first());

const stopSpaces = async (user) => {
  let failed = 0;
  for (const space of await listRunningSpacesOf(user.id)) {
    try {
      await adminStopSpace(space.id, { reason: 'access_ended' });
    } catch (err) {
      failed++;
      log.error('Failed to stop a space after event access ended', { spaceId: space.id, err });
    }
  }
  return failed === 0;
};

const sendNotice = async (user, ending, now) => {
  const token = randomHex(32);
  const expires = new Date(now + CLAIM_DAYS * DAY_MS);
  const spaces = await pg('spaces').where('user_id', user.id).orderBy('id').select('name', 'type');
  const record = await createRecord(NOTICES_TABLE, {
    email: user.email,
    username: user.username,
    event: ending.event_name,
    'event ended': longDate(Date.parse(ending.ended_at) - GRACE_MS),
    spaces: spaces
      .map(({ name, type }) => {
        const label = configFor(type)?.title ?? type;
        return name && name !== label ? `${label}: ${name}` : label;
      })
      .join(', '),
    link: `${config.frontendUrl}/claim?token=${token}`,
    'link expires': longDate(expires),
    'deleted on': longDate(ending.delete_after),
  });
  await pg('event_access_endings')
    .where('user_id', user.id)
    .update({
      notice_sent_at: new Date(now),
      notice_record_id: record.id,
      claim_token_hash: hashToken(token),
      claim_expires_at: expires,
    });
};

const forgetNotice = async (ending) => {
  if (!ending.notice_record_id) return;
  await deleteRecords(NOTICES_TABLE, [ending.notice_record_id]);
  await pg('event_access_endings').where('user_id', ending.user_id).update({ notice_record_id: null });
};

const deleteAccount = async (user) => {
  const spaces = await pg('spaces').where('user_id', user.id).pluck('id');
  for (const spaceId of spaces) await adminDeleteSpace(spaceId);
  await pseudonymizeAuditTrail(user);
  await pg('users').where('id', user.id).delete();
  log.info('Deleted an unclaimed event account', { userId: user.id, spaces: spaces.length });
};

const processUser = async (userId, now, summary) => {
  const user = await findUserById(userId);
  if (!user) return;
  const access = await spaceAccess(user);
  let ending = await pg('event_access_endings').where('user_id', userId).first();

  if (access.ok || !access.event) {
    if (ending) {
      await forgetNotice(ending);
      await pg('event_access_endings').where('user_id', userId).delete();
      summary.restored++;
    }
    return;
  }

  if (!ending) {
    const endedAt = new Date(access.event.until);
    [ending] = await pg('event_access_endings')
      .insert({
        user_id: userId,
        event_name: access.event.name,
        ended_at: endedAt,
        delete_after: new Date(endedAt.getTime() + DELETE_DAYS * DAY_MS),
      })
      .returning('*');
    summary.ended++;
  }

  if (!ending.spaces_stopped_at && (await stopSpaces(user))) {
    await pg('event_access_endings')
      .where('user_id', userId)
      .update({ spaces_stopped_at: new Date(now) });
  }

  const unclaimed = !user.email_verified_at && !user.hackclub_id && !ending.claimed_at;
  if (!unclaimed) {
    await forgetNotice(ending);
    return;
  }

  if (!ending.notice_sent_at && now < Date.parse(ending.delete_after)) {
    if (await pg('spaces').where('user_id', userId).first()) {
      await sendNotice(user, ending, now);
      summary.noticed++;
    }
  } else if (ending.notice_record_id && ending.claim_expires_at && Date.parse(ending.claim_expires_at) <= now) {
    await forgetNotice(ending);
  }

  if (Date.parse(ending.delete_after) <= now && !(await hasRole(userId))) {
    await forgetNotice(ending);
    await deleteAccount(user);
    summary.deleted++;
  }
};

export const processEndedEventAccess = async ({ now = Date.now() } = {}) => {
  const summary = { ended: 0, noticed: 0, deleted: 0, restored: 0, failed: 0 };
  for (const userId of await candidates()) {
    try {
      await processUser(userId, now, summary);
    } catch (err) {
      summary.failed++;
      log.error('Failed to process ended event access', { userId, err });
    }
  }
  return summary;
};

export const claimAccount = async (token, now = Date.now()) => {
  const ending = await pg('event_access_endings')
    .where('claim_token_hash', hashToken(String(token)))
    .first();
  if (!ending || ending.claimed_at || !ending.claim_expires_at || Date.parse(ending.claim_expires_at) <= now) {
    throw new NotFound('This link has expired or was already used. If you used it, sign in with your username.', {
      code: 'claim_invalid',
    });
  }
  const user = await findUserById(ending.user_id);
  if (!user) throw new NotFound('This account no longer exists.', { code: 'claim_invalid' });

  await pg
    .transaction(async (trx) => {
      if (!user.email_verified_at)
        await trx('users')
          .where('id', user.id)
          .update({ email_verified_at: new Date(now) });
      await trx('event_access_endings')
        .where('user_id', user.id)
        .update({ claimed_at: new Date(now), claim_token_hash: null });
    })
    .catch((err) => {
      if (err.code === '23505') {
        throw new Conflict(
          "Another Spaces account confirmed this email first, so this one can't use it. Ask the event's organizers for help.",
          { code: 'email_taken', cause: err },
        );
      }
      throw err;
    });
  await forgetNotice(ending).catch((err) => log.error('Failed to remove a claimed notice', { err }));
  return findUserById(user.id);
};
