import pg from '../../lib/db.js';

export const recordAttendance = (eventId, userId, eventName, db = pg) =>
  db('event_attendees')
    .insert({ event_id: eventId, user_id: userId, event_name: eventName })
    .onConflict(['event_id', 'user_id'])
    .merge({ event_name: eventName, last_signed_in_at: pg.fn.now() });

export const attendeeCounts = async () =>
  new Map(
    (await pg('event_attendees').select('event_id').count('* as count').groupBy('event_id')).map((row) => [
      row.event_id,
      Number(row.count),
    ]),
  );

export const listAttendees = (eventId) =>
  pg('event_attendees as a')
    .join('users as u', 'u.id', 'a.user_id')
    .leftJoin(pg('spaces').select('user_id').count('* as spaces').groupBy('user_id').as('s'), 's.user_id', 'a.user_id')
    .where('a.event_id', eventId)
    .orderBy('a.first_signed_in_at', 'desc')
    .select(
      'u.id',
      'u.username',
      'u.email',
      'a.first_signed_in_at',
      'a.last_signed_in_at',
      pg.raw('coalesce(s.spaces, 0)::int as spaces'),
    );

export const removeAllAttendees = async (eventId) =>
  (await pg('event_attendees').where('event_id', eventId).delete().returning('user_id')).map((row) => row.user_id);

export const removeAttendee = (eventId, userId) =>
  pg('event_attendees').where({ event_id: eventId, user_id: userId }).delete();

export const userEvents = (userId) =>
  pg('event_attendees').where('user_id', userId).orderBy('last_signed_in_at', 'desc').select('event_id', 'event_name');

export const attendeeCount = async (eventId, db = pg) =>
  Number((await db('event_attendees').where('event_id', eventId).count('* as count').first()).count);

export const isAttendee = async (eventId, userId, db = pg) =>
  Boolean(await db('event_attendees').where({ event_id: eventId, user_id: userId }).first());
