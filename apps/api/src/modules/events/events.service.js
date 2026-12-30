import crypto from 'crypto';
import { isVerifiedStatus } from '../../integrations/hackclub-auth.js';
import { createRecord, deleteRecords, listRecords, updateRecord } from '../../integrations/airtable.js';
import { Conflict, Forbidden, NotFound, ServiceUnavailable } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import {
  attendeeCount,
  attendeeCounts,
  attendeesSharingMailbox,
  isAttendee,
  isRemoved,
  recordAttendance,
  userEvents,
} from './attendees.repo.js';
import { createHold, findHold, holdCap, holdCount, holdCounts, takeHold } from './holds.repo.js';
import pg from '../../lib/db.js';

export const EVENTS_TABLE = 'Events';
export const EVENT_STATUSES = ['Upcoming', 'Active', 'Ended'];

const CACHE_MS = 15 * 1000;
export const GRACE_MS = 2 * 24 * 60 * 60 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

let cache = null;

export const normalizeEventCode = (code) =>
  String(code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

export const generateEventCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');

const toEvent = (record) => {
  const status = EVENT_STATUSES.includes(record.fields.Status) ? record.fields.Status : 'Upcoming';
  const endedAt =
    status === 'Ended' && record.fields['Ended at'] ? new Date(record.fields['Ended at']).toISOString() : null;
  const max = Number(record.fields['Max people']);
  return {
    id: record.id,
    name: String(record.fields.Name ?? '').trim(),
    code: normalizeEventCode(record.fields.Code),
    status,
    endedAt,
    accessEndsAt: endedAt ? new Date(new Date(endedAt).getTime() + GRACE_MS).toISOString() : null,
    maxPeople: Number.isInteger(max) && max > 0 ? max : null,
  };
};

const recordEndings = (events) =>
  events.map((event) => {
    if (event.status !== 'Ended' || event.endedAt) return event;
    const endedAt = new Date().toISOString();
    updateRecord(EVENTS_TABLE, event.id, { 'Ended at': endedAt }).catch((err) =>
      logger.error(`Failed to record when event ${event.id} ended`, { err }),
    );
    return { ...event, endedAt, accessEndsAt: new Date(Date.parse(endedAt) + GRACE_MS).toISOString() };
  });

const forget = () => {
  cache = null;
};

export const listEvents = async ({ fresh = false } = {}) => {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.events;
  try {
    const events = recordEndings((await listRecords(EVENTS_TABLE)).map(toEvent));
    cache = { at: Date.now(), events };
    return events;
  } catch (err) {
    logger.error('Failed to load events from Airtable', { err });
    throw new ServiceUnavailable("Couldn't load events right now. Please try again in a few minutes.");
  }
};

export const findActiveEvent = async (code) => {
  const wanted = normalizeEventCode(code);
  if (!wanted) return null;
  const events = await listEvents();
  return events.find((event) => event.code === wanted && event.status === 'Active') ?? null;
};

const EVENT_FULL = "This event is full, so its code can't add anyone else. Ask the event's organizers.";

const eventFull = () => new Forbidden(EVENT_FULL, { code: 'event_full' });

const removedFromEvent = () =>
  new Forbidden(
    "You were removed from this event, so its code doesn't work for your account. Ask the event's organizers.",
    {
      code: 'event_removed',
    },
  );

const joinedAlready = () =>
  new Forbidden(
    "You're already in this event with another version of this email, such as one with a + or extra dots. Use that one instead.",
    { code: 'event_joined_already' },
  );

const isInEvent = async (event, person, db = pg) => {
  if (person.id) {
    if (await isRemoved(event.id, person.id, db)) throw removedFromEvent();
    if (await isAttendee(event.id, person.id, db)) return true;
  }
  const others = await attendeesSharingMailbox(event.id, person, db);
  if (others.some((other) => other.removed_at)) throw removedFromEvent();
  if (others.length && !isVerifiedStatus(person.hackclub_verification_status)) throw joinedAlready();
  return false;
};

const hasRoom = async (event, db = pg) => (await attendeeCount(event.id, db)) < event.maxPeople;

const lockedTo = (event, work) =>
  pg.transaction(async (trx) => {
    await trx.raw('select pg_advisory_xact_lock(hashtext(?))', [`event:${event.id}`]);
    return work(trx);
  });

export const requireOpenEvent = async (code, { person = null, hold = null } = {}) => {
  const event = await findActiveEvent(code);
  if (!event) {
    throw new Forbidden("That event code isn't active. Check it with the event's organizers.", {
      code: 'event_inactive',
    });
  }
  if (person && (await isInEvent(event, person))) return event;
  if (!event.maxPeople) return event;
  if (await findHold(event.id, hold)) return event;
  if (!(await hasRoom(event))) throw eventFull();
  return event;
};

export const holdSpot = async (code, hold = null) => {
  const event = await requireOpenEvent(code, { hold });
  if (!event.maxPeople) return { event, hold: null };
  return lockedTo(event, async (trx) => {
    if (await findHold(event.id, hold, trx)) return { event, hold };
    if (!(await hasRoom(event, trx))) throw eventFull();
    if ((await holdCount(event.id, trx)) >= holdCap(event.maxPeople)) return { event, hold: null };
    return { event, hold: await createHold(event.id, trx) };
  });
};

export const admitToEvent = (event, { person, makeUser = null, hold = null }) =>
  lockedTo(event, async (trx) => {
    const returning = await isInEvent(event, person, trx);
    const held = await takeHold(event.id, hold, trx);
    if (event.maxPeople && !held && !returning && !(await hasRoom(event, trx))) throw eventFull();
    const member = person.id ? person : await makeUser(trx);
    await recordAttendance(event.id, member.id, event.name, trx);
    return member;
  });

export const eventAccessFor = async (userId, { now = Date.now(), eventRows = null } = {}) => {
  const rows = eventRows ?? (await userEvents(userId));
  if (!rows.length) return { current: null, lastEnded: null };
  const events = new Map((await listEvents()).map((event) => [event.id, event]));
  let current = null;
  let lastEnded = null;
  for (const row of rows) {
    const event = events.get(row.event_id);
    if (!event) continue;
    if (event.status === 'Active') {
      current = { name: event.name, until: null };
      break;
    }
    if (event.status !== 'Ended' || !event.accessEndsAt) continue;
    const until = event.accessEndsAt;
    if (Date.parse(until) > now) {
      if (!current || Date.parse(until) > Date.parse(current.until)) current = { name: event.name, until };
    } else if (!lastEnded || Date.parse(until) > Date.parse(lastEnded.until)) {
      lastEnded = { name: event.name, until };
    }
  }
  return { current, lastEnded };
};

export const listEventsWithAttendees = async () => {
  const [events, counts, holds] = await Promise.all([listEvents({ fresh: true }), attendeeCounts(), holdCounts()]);
  return events.map((event) => ({ ...event, attendees: counts.get(event.id) ?? 0, holds: holds.get(event.id) ?? 0 }));
};

const requireUniqueCode = (events, code, exceptId = null) => {
  if (events.some((event) => event.code === code && event.id !== exceptId)) {
    throw new Conflict('Another event already uses that code. Pick a different one.');
  }
};

const endingFields = (status) => ({ 'Ended at': status === 'Ended' ? new Date().toISOString() : null });

export const createEvent = async ({ name, code, status, maxPeople = null }) => {
  const events = await listEvents({ fresh: true });
  const finalCode = normalizeEventCode(code) || generateEventCode();
  requireUniqueCode(events, finalCode);
  const record = await createRecord(EVENTS_TABLE, {
    Name: name,
    Code: finalCode,
    Status: status,
    'Max people': maxPeople,
    ...endingFields(status),
  });
  forget();
  return toEvent(record);
};

export const deleteEvent = async (eventId) => {
  const event = await findEvent(eventId);
  await deleteRecords(EVENTS_TABLE, [event.id]);
  forget();
  return event;
};

export const findEvent = async (eventId) => {
  const event = (await listEvents({ fresh: true })).find((item) => item.id === eventId);
  if (!event) throw new NotFound('Event not found');
  return event;
};

export const updateEvent = async (eventId, changes) => {
  const events = await listEvents({ fresh: true });
  const current = events.find((event) => event.id === eventId);
  if (!current) throw new NotFound('Event not found');
  const fields = {};
  if (changes.name !== undefined) fields.Name = changes.name;
  if (changes.status !== undefined && changes.status !== current.status) {
    fields.Status = changes.status;
    Object.assign(fields, endingFields(changes.status));
  }
  if (changes.maxPeople !== undefined) fields['Max people'] = changes.maxPeople;
  if (changes.code !== undefined) {
    const code = normalizeEventCode(changes.code);
    requireUniqueCode(events, code, eventId);
    fields.Code = code;
  }
  const record = await updateRecord(EVENTS_TABLE, eventId, fields);
  forget();
  return { before: current, after: toEvent(record) };
};
