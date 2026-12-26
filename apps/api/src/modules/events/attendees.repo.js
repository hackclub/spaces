import pg from '../../lib/db.js';
import { emailDomains, sameMailbox } from '../../lib/validation.js';

export const recordAttendance = (eventId, userId, eventName, db = pg) =>
  db('event_attendees')
    .insert({ event_id: eventId, user_id: userId, event_name: eventName })
    .onConflict(['event_id', 'user_id'])
    .merge({ event_name: eventName, last_signed_in_at: pg.fn.now() });

export const attendeeCounts = async () =>
  new Map(
    (
      await pg('event_attendees').whereNull('removed_at').select('event_id').count('* as count').groupBy('event_id')
    ).map((row) => [row.event_id, Number(row.count)]),
  );

export const listAttendees = (eventId) =>
  pg('event_attendees as a')
    .join('users as u', 'u.id', 'a.user_id')
    .leftJoin(pg('spaces').select('user_id').count('* as spaces').groupBy('user_id').as('s'), 's.user_id', 'a.user_id')
    .where('a.event_id', eventId)
    .orderByRaw('a.removed_at is not null, a.first_signed_in_at desc')
    .select(
      'u.id',
      'u.username',
      'u.email',
      'a.first_signed_in_at',
      'a.last_signed_in_at',
      'a.removed_at',
      pg.raw('coalesce(s.spaces, 0)::int as spaces'),
    );

export const removeAllAttendees = async (eventId) =>
  (await pg('event_attendees').where('event_id', eventId).delete().returning('user_id')).map((row) => row.user_id);

export const removeAttendee = (eventId, userId) =>
  pg('event_attendees')
    .where({ event_id: eventId, user_id: userId })
    .whereNull('removed_at')
    .update({ removed_at: pg.fn.now() });

export const restoreAttendee = (eventId, userId) =>
  pg('event_attendees')
    .where({ event_id: eventId, user_id: userId })
    .whereNotNull('removed_at')
    .update({ removed_at: null });

export const isRemoved = async (eventId, userId, db = pg) =>
  Boolean(await db('event_attendees').where({ event_id: eventId, user_id: userId }).whereNotNull('removed_at').first());

export const attendeesSharingMailbox = async (eventId, { id = null, email }, db = pg) => {
  const people = await db('event_attendees as a')
    .join('users as u', 'u.id', 'a.user_id')
    .where('a.event_id', eventId)
    .whereRaw("split_part(lower(u.email), '@', 2) = any(?)", [emailDomains(email)])
    .select('u.id', 'u.email', 'a.removed_at');
  return people.filter((person) => person.id !== id && sameMailbox(person.email, email));
};

export const userEvents = (userId) =>
  pg('event_attendees')
    .where('user_id', userId)
    .whereNull('removed_at')
    .orderBy('last_signed_in_at', 'desc')
    .select('event_id', 'event_name');

export const attendeeCount = async (eventId, db = pg) =>
  Number(
    (await db('event_attendees').where('event_id', eventId).whereNull('removed_at').count('* as count').first()).count,
  );

export const isAttendee = async (eventId, userId, db = pg) =>
  Boolean(await db('event_attendees').where({ event_id: eventId, user_id: userId }).whereNull('removed_at').first());
