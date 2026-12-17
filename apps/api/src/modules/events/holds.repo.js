import pg from '../../lib/db.js';
import { hashToken, randomHex } from '../../lib/crypto.js';

export const HOLD_MINUTES = 10;

export const holdCap = (maxPeople) => Math.max(2, Math.floor(maxPeople / 4));

const liveSince = () => new Date(Date.now() - HOLD_MINUTES * 60 * 1000);

export const holdCount = async (eventId, db = pg) =>
  Number(
    (
      await db('event_holds')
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

export const findHold = (eventId, token, db = pg) =>
  token
    ? db('event_holds')
        .where({ event_id: eventId, token_hash: hashToken(String(token)) })
        .where('created_at', '>', liveSince())
        .first()
    : null;

export const createHold = async (eventId, db = pg) => {
  const token = randomHex(32);
  await db('event_holds').where('event_id', eventId).where('created_at', '<=', liveSince()).delete();
  await db('event_holds').insert({ event_id: eventId, token_hash: hashToken(token) });
  return token;
};

export const clearHolds = (eventId) => pg('event_holds').where('event_id', eventId).delete();

export const takeHold = async (eventId, token, db = pg) =>
  token
    ? Boolean(
        await db('event_holds')
          .where({ event_id: eventId, token_hash: hashToken(String(token)) })
          .where('created_at', '>', liveSince())
          .delete(),
      )
    : false;
