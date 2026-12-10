import pg from '../../lib/db.js';
import { hashToken, randomHex } from '../../lib/crypto.js';

export const holdCount = async (eventId) =>
  Number((await pg('event_holds').where('event_id', eventId).count('* as count').first()).count);

export const holdCounts = async () =>
  new Map(
    (await pg('event_holds').select('event_id').count('* as count').groupBy('event_id')).map((row) => [
      row.event_id,
      Number(row.count),
    ]),
  );

export const findHold = (eventId, token) =>
  token
    ? pg('event_holds')
        .where({ event_id: eventId, token_hash: hashToken(String(token)) })
        .first()
    : null;

export const createHold = async (eventId) => {
  const token = randomHex(32);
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
