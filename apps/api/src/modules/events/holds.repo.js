import pg from '../../lib/db.js';
import { hashToken, randomHex } from '../../lib/crypto.js';

export const HOLD_MINUTES = 30;

const liveSince = () => new Date(Date.now() - HOLD_MINUTES * 60 * 1000);

export const holdCount = async (eventId) =>
  Number(
    (
      await pg('event_holds')
        .where('event_id', eventId)
        .where('created_at', '>', liveSince())
        .count('* as count')
        .first()
    ).count,
  );

export const holdCounts = async () =>
  new Map(
    (
      await pg('event_holds')
        .where('created_at', '>', liveSince())
        .select('event_id')
        .count('* as count')
        .groupBy('event_id')
    ).map((row) => [row.event_id, Number(row.count)]),
  );

export const findHold = (eventId, token) =>
  token
    ? pg('event_holds')
        .where({ event_id: eventId, token_hash: hashToken(String(token)) })
        .where('created_at', '>', liveSince())
        .first()
    : null;

export const createHold = async (eventId) => {
  const token = randomHex(32);
  await pg('event_holds').where('event_id', eventId).where('created_at', '<=', liveSince()).delete();
  await pg('event_holds').insert({ event_id: eventId, token_hash: hashToken(token) });
  return token;
};

export const clearHolds = (eventId) => pg('event_holds').where('event_id', eventId).delete();

export const releaseHold = (eventId, token) =>
  token
    ? pg('event_holds')
        .where({ event_id: eventId, token_hash: hashToken(String(token)) })
        .delete()
    : 0;
