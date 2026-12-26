import express from 'express';
import { requirePermission } from '../admin/admin.middleware.js';
import { logAdminAction } from '../admin/admin-log.repo.js';
import { validate } from '../../lib/http/validate.js';
import { z, id } from '../../lib/schemas.js';
import { NotFound } from '../../lib/errors.js';
import { findUserById } from '../users/users.repo.js';
import {
  EVENT_STATUSES,
  createEvent,
  deleteEvent,
  findEvent,
  listEventsWithAttendees,
  normalizeEventCode,
  updateEvent,
} from './events.service.js';
import { listAttendees, removeAllAttendees, removeAttendee, restoreAttendee } from './attendees.repo.js';
import { clearHolds } from './holds.repo.js';
import { stopSpacesWithoutAccess } from './access-end.service.js';

const router = express.Router();

router.use(requirePermission('events.manage'));

const eventParams = z.object({
  eventId: z.string().regex(/^rec[A-Za-z0-9]{1,32}$/, 'Event not found'),
});

const name = z
  .string('Give the event a name')
  .trim()
  .min(1, 'Give the event a name')
  .max(100, 'Keep the name under 100 characters');
const code = z
  .string()
  .max(64, 'Keep the code under 64 characters')
  .refine((value) => normalizeEventCode(value).length >= 4, 'Codes need at least 4 letters or numbers');
const status = z.enum(EVENT_STATUSES, 'Status must be Upcoming, Active or Ended');
const maxPeople = z
  .number('Max people must be a number')
  .int('Max people must be a whole number')
  .min(1, 'Max people must be at least 1')
  .max(100000, 'Max people is too large')
  .nullable();

router.get('/', async (req, res) => {
  res.status(200).json({ success: true, data: await listEventsWithAttendees() });
});

router.post(
  '/',
  validate({
    body: z.object({
      name,
      code: code.optional(),
      status: status.default('Upcoming'),
      maxPeople: maxPeople.optional(),
    }),
  }),
  async (req, res) => {
    const event = await createEvent(req.body);
    await logAdminAction(req.user, 'event.create', {
      details: {
        event_id: event.id,
        name: event.name,
        code: event.code,
        status: event.status,
        maxPeople: event.maxPeople,
      },
    });
    res
      .status(201)
      .json({ success: true, message: `${event.name} created`, data: { ...event, attendees: 0, holds: 0 } });
  },
);

router.patch(
  '/:eventId',
  validate({
    params: eventParams,
    body: z
      .object({
        name: name.optional(),
        code: code.optional(),
        status: status.optional(),
        maxPeople: maxPeople.optional(),
      })
      .refine((body) => Object.values(body).some((value) => value !== undefined), 'Nothing to change'),
  }),
  async (req, res) => {
    const { before, after } = await updateEvent(req.params.eventId, req.body);
    const changes = Object.fromEntries(
      ['name', 'code', 'status', 'maxPeople']
        .filter((key) => before[key] !== after[key])
        .map((key) => [key, { from: before[key], to: after[key] }]),
    );
    if (Object.keys(changes).length) {
      await logAdminAction(req.user, 'event.update', { details: { event_id: after.id, name: after.name, changes } });
    }
    res.status(200).json({ success: true, message: `${after.name} updated`, data: after });
  },
);

router.delete('/:eventId', validate({ params: eventParams }), async (req, res) => {
  const event = await deleteEvent(req.params.eventId);
  const userIds = await removeAllAttendees(event.id);
  await clearHolds(event.id);
  const { stopped } = await stopSpacesWithoutAccess(userIds);
  await logAdminAction(req.user, 'event.delete', {
    details: { event_id: event.id, name: event.name, code: event.code, attendees: userIds.length, stopped },
  });
  res.status(200).json({
    success: true,
    message: `${event.name} deleted`,
    data: { attendees: userIds.length, stopped },
  });
});

router.get('/:eventId/attendees', validate({ params: eventParams }), async (req, res) => {
  const event = await findEvent(req.params.eventId);
  res.status(200).json({ success: true, data: { event, attendees: await listAttendees(event.id) } });
});

router.delete(
  '/:eventId/attendees/:userId',
  validate({ params: eventParams.extend({ userId: id('Invalid user ID') }) }),
  async (req, res) => {
    const event = await findEvent(req.params.eventId);
    const target = await findUserById(req.params.userId);
    if (!target || !(await removeAttendee(event.id, target.id))) {
      throw new NotFound('That person never signed in with this event');
    }
    await stopSpacesWithoutAccess([target.id]);
    await logAdminAction(req.user, 'event.remove_attendee', {
      targetUser: target,
      details: { event_id: event.id, name: event.name, username: target.username },
    });
    res.status(200).json({ success: true, message: `${target.username} removed from ${event.name}` });
  },
);

router.post(
  '/:eventId/attendees/:userId/restore',
  validate({ params: eventParams.extend({ userId: id('Invalid user ID') }) }),
  async (req, res) => {
    const event = await findEvent(req.params.eventId);
    const target = await findUserById(req.params.userId);
    if (!target || !(await restoreAttendee(event.id, target.id))) {
      throw new NotFound("That person wasn't removed from this event");
    }
    await logAdminAction(req.user, 'event.restore_attendee', {
      targetUser: target,
      details: { event_id: event.id, name: event.name, username: target.username },
    });
    res.status(200).json({ success: true, message: `${target.username} can use ${event.name}'s code again` });
  },
);

export default router;
