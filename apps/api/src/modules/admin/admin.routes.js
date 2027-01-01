import express from 'express';
import {
  requirePermission,
  requirePermissions,
  requireSuperadmin,
  requireRoleGranting,
  requireStaff,
} from './admin.middleware.js';
import {
  getUserRoles,
  canManageUser,
  STAFF_ONLY_MESSAGE,
  STAFF_PERMISSION_KEYS,
  isStaffRole,
} from '../roles/permissions.service.js';
import { adminDeleteSpace, adminStopSpace } from '../spaces/lifecycle.service.js';
import { spaceConfigs, isBeta } from '../spaces/catalog.js';
import {
  betaOverrides,
  setTypeBeta,
  setTypePrebuiltImage,
  usesPrebuiltImage,
  desktopImagesForEveryone,
  setDesktopImagesForEveryone,
} from '../spaces/type-settings.repo.js';
import { findSpaceById, findOwnedSpace } from '../spaces/spaces.repo.js';
import { isBusy } from '../spaces/transitions.js';
import {
  hasTemplates,
  listTemplates,
  listSpaceTypes,
  rebuildAndLog,
  startRebuild,
} from '../spaces/templates.service.js';
import {
  getHackatimeReport,
  hackatimeReportTypes,
  hackatimeConfigured,
  recalculateSpacesActivity,
} from '../hackatime/activity.service.js';
import { getSandboxStats, findSandbox, runInSpace } from '../../integrations/vercel-sandbox.js';
import { getUsage, listRunsAt, listUnusualSpaces, markRunsChecked, UNUSUAL_RUNS } from '../spaces/space-runs.repo.js';
import { getMeasurements } from '../spaces/measurements.repo.js';
import { getWarnings } from '../spaces/space-warnings.service.js';
import { countOrphanSnapshots, deleteOrphanSnapshots } from '../spaces/snapshots.service.js';
import { getStats } from './stats.repo.js';
import { logAdminAction, getAdminActions, getAdminActionTypes } from './admin-log.repo.js';
import { pseudonymizeAuditTrail } from './retention.service.js';
import { hostnameOf, maskEmail } from '../../lib/validation.js';
import { deleteUserMcpTokens } from '../mcp/mcp-tokens.repo.js';
import { signInEmailUse } from '../auth/sign-in-emails.service.js';
import { BadGateway, BadRequest, Conflict, Forbidden, NotFound } from '../../lib/errors.js';
import { validate, validateInput, idParam } from '../../lib/http/validate.js';
import { z, id as idField, emailField, integerId, flag, noteText, reason as reasonField } from '../../lib/schemas.js';
import { findUserById } from '../users/users.repo.js';
import { deleteAllUserSessions } from '../sessions/sessions.repo.js';
import { endSessions } from '../sessions/sessions.service.js';
import {
  findRoleById,
  findRolesByIds,
  listRoles,
  findUserRole,
  addUserRoleIfMissing,
  removeUserRole,
  replaceUserRoles,
  listInvites,
  findInvite,
  insertInvite,
  deleteInvite,
} from '../roles/roles.repo.js';
import {
  clearSuspension,
  deleteBlockedSignIn,
  keepBlockAfterDeletion,
  listBlockedSignIns,
  markSuspended,
} from '../suspensions/suspensions.repo.js';
import { dropLostAccess } from '../roles/lost-access.service.js';
import {
  countSpacesOverview,
  listUsersWithActivity,
  listSpacesWithOwners,
  summarizeUsers,
  summarizeSpaces,
  SPACE_STATUS_KEYS,
  updateUserReturning,
  findUserByEmailIgnoringCase,
  listRunningSpaceIds,
  listUserSpaceSummaries,
  deleteUser,
} from './admin.repo.js';
import { onOff, userFilterQuery } from './user-filters.js';
import { searchEverything } from './search.repo.js';
import { getTimeline, readTimelineCursor } from './timeline.repo.js';
import { addUserNote, deleteUserNote, findUserNote, listUserNotes } from './user-notes.repo.js';
import { USER_SORTS, SPACE_SORTS, readCursor, nextCursor } from './list-sorting.js';
import { logger } from '../../lib/logger.js';

const router = express.Router();

router.param('userId', idParam('Invalid user ID'));
router.param('spaceId', idParam('Invalid space ID'));
router.param('blockId', idParam('Invalid block ID'));
router.param('noteId', idParam('Invalid note ID'));

const route =
  (...endpoints) =>
  (...handlers) => {
    for (const [method, path] of endpoints) router[method](path, ...handlers);
  };

const read = (path) => route(['get', path], ['post', path]);

const INACTIVE_DAYS = 90;
const inactiveSince = () => new Date(Date.now() - INACTIVE_DAYS * 24 * 60 * 60 * 1000);

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const emailsFor = (req) => (req.permissions.has('users.view') ? (email) => email : maskEmail);

const findTarget = async (req) => {
  const target = await findUserById(req.params.userId);
  if (!target) {
    throw new NotFound('User not found');
  }
  if (!(await canManageUser(req.user, target))) {
    throw new Forbidden(STAFF_ONLY_MESSAGE);
  }
  return target;
};

router.get('/sign-in-emails', requireStaff, async (req, res) => {
  res.status(200).json({ success: true, data: await signInEmailUse() });
});

read('/analytics')(requirePermission('stats.view'), async (req, res) => {
  const { userCount, spaceCount, activeSpaces, inactiveSpaces } = await countSpacesOverview(inactiveSince());

  res.status(200).json({
    success: true,
    data: {
      totalUsers: Number(userCount.count),
      totalSpaces: Number(spaceCount.count),
      activeSpaces: Number(activeSpaces.count),
      inactiveSpaces: Number(inactiveSpaces.count),
      inactiveDays: INACTIVE_DAYS,
    },
  });
});

const dayRange = (allowed, fallback) =>
  z
    .any()
    .optional()
    .transform((value) => (allowed.includes(Number(value)) ? Number(value) : fallback));

read('/usage')(
  requirePermission('usage.view'),
  validateInput(z.object({ days: dayRange([1, 7, 30], 7) })),
  async (req, res) => {
    const { days } = req.input;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    res.status(200).json({
      success: true,
      data: {
        days,
        users: (await getUsage(since)).map((user) => ({ ...user, email: emailsFor(req)(user.email) })),
      },
    });
  },
);

router.get('/unusual-runs', requirePermission('usage.view'), async (req, res) => {
  const showEmail = emailsFor(req);
  const spaces = await listUnusualSpaces();
  res.status(200).json({
    success: true,
    data: {
      days: UNUSUAL_RUNS.days,
      limits: { cpu_hours: UNUSUAL_RUNS.cpuHours, sent_bytes: UNUSUAL_RUNS.sentBytes },
      spaces: spaces.map((space) => ({ ...space, email: showEmail(space.email) })),
    },
  });
});

router.post(
  '/unusual-runs/check',
  requirePermission('usage.view'),
  validate({ body: z.object({ space_id: integerId('Which space?') }) }),
  async (req, res) => {
    const { space_id: spaceId } = req.body;
    const runs = await markRunsChecked(spaceId, req.user.id);
    if (runs.length === 0) {
      throw new NotFound('Nothing left to check for that space');
    }

    const [owner, space] = await Promise.all([findUserById(runs[0].user_id), findSpaceById(spaceId)]);
    await logAdminAction(req.user, 'space.usage_check', {
      targetUser: owner,
      targetSpaceId: spaceId,
      details: { space_id: spaceId, name: space?.name ?? null, type: runs[0].type, runs: runs.length },
    });

    res.status(200).json({
      success: true,
      message: `Marked as checked. This space won't be listed again for ${UNUSUAL_RUNS.days} days.`,
    });
  },
);

route(['get', '/measurements'])(
  requirePermission('usage.view'),
  validateInput(z.object({ days: dayRange([1, 7, 30], 7) })),
  async (req, res) => {
    const { days } = req.input;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [warnings, measurements] = await Promise.all([getWarnings(), getMeasurements(since)]);

    res.status(200).json({ success: true, data: { days, ...warnings, ...measurements } });
  },
);

read('/stats')(
  requirePermission('stats.view'),
  validateInput(z.object({ days: dayRange([7, 30, 90], 30) })),
  async (req, res) => {
    const { days } = req.input;

    res.status(200).json({
      success: true,
      data: await getStats(days),
    });
  },
);

read('/sandbox-stats')(requirePermission('sandbox.view'), async (req, res) => {
  res.status(200).json({
    success: true,
    data: await getSandboxStats(),
  });
});

const listInput = (sorts) =>
  z.object({
    cursor: z.unknown().optional(),
    limit: z.coerce.number().int().min(1).max(500).catch(100),
    search: z
      .string()
      .trim()
      .max(254)
      .transform((value) => value || null)
      .catch(null),
    match: z.enum(['shown'], 'match must be shown').optional(),
    sort: z.enum(Object.keys(sorts), `sort must be one of ${Object.keys(sorts).join(', ')}`).default('newest'),
    summary: onOff('summary').default(false),
  });

const sendList = async (res, { sort, limit, summary, list, summarize }) => {
  const [rows, counts] = await Promise.all([list(), summary ? summarize() : null]);
  res.status(200).json({
    success: true,
    data: rows.map(({ sort_key: sortKey, ...row }) => row),
    next_cursor: rows.length === limit ? nextCursor(sort, rows[rows.length - 1]) : null,
    ...(counts ? { summary: counts } : {}),
  });
};

read('/users')(
  requirePermission('users.view'),
  validateInput(listInput(USER_SORTS).extend(userFilterQuery)),
  async (req, res) => {
    const { cursor: given, limit, search, match, sort: name, summary, ...filters } = req.input;
    const sort = USER_SORTS[name];
    const cursor = readCursor(sort, given);
    const wanted = { search, partialIds: match === 'shown', filters };
    await sendList(res, {
      sort,
      limit,
      summary,
      list: () => listUsersWithActivity(STAFF_PERMISSION_KEYS, { ...wanted, sort, cursor, limit }),
      summarize: () => summarizeUsers(wanted),
    });
  },
);

const IDS_MESSAGE = 'ids must be up to 100 space IDs with commas between them';

const spaceListInput = listInput(SPACE_SORTS).extend({
  type: z.string('type must be text').trim().min(1, 'type is empty').max(100, 'type is too long').optional(),
  status: z.enum(SPACE_STATUS_KEYS, `status must be one of ${SPACE_STATUS_KEYS.join(', ')}`).optional(),
  ids: z
    .string(IDS_MESSAGE)
    .transform((value) => /** @type {unknown[]} */ (value.split(',')))
    .pipe(z.array(idField(IDS_MESSAGE)).max(100, IDS_MESSAGE))
    .optional(),
});

read('/spaces')(requirePermission('spaces.view'), validateInput(spaceListInput), async (req, res) => {
  const { cursor: given, limit, search, match, sort: name, summary, type, status, ids } = req.input;
  const sort = SPACE_SORTS[name];
  const cursor = readCursor(sort, given);
  const showEmail = emailsFor(req);
  const masked = match === 'shown' ? 'masked' : null;
  const wanted = {
    search,
    partialIds: match === 'shown',
    emails: req.permissions.has('users.view') ? 'whole' : masked,
    type,
    status,
    ids,
    inactiveSince: inactiveSince(),
  };
  await sendList(res, {
    sort,
    limit,
    summary,
    list: async () =>
      (await listSpacesWithOwners({ ...wanted, sort, cursor, limit })).map((space) => ({
        ...space,
        email: showEmail(space.email),
      })),
    summarize: () => summarizeSpaces(wanted),
  });
});

router.get(
  '/space-addresses',
  requirePermission('spaces.view'),
  validate({ query: z.object({ url: z.string('Paste a space address').trim().max(2000) }) }),
  async (req, res) => {
    const hostname = hostnameOf(req.query.url);
    if (!hostname) {
      throw new BadRequest("That doesn't look like a web address");
    }
    const showEmail = emailsFor(req);
    const runs = await listRunsAt(hostname);
    res.status(200).json({
      success: true,
      data: { hostname, runs: runs.map((run) => ({ ...run, email: showEmail(run.email) })) },
    });
  },
);

router.get(
  '/search',
  requireStaff,
  validate({
    query: z.object({
      q: z.string('Search for something').trim().min(1, 'Search for something').max(254, 'That search is too long'),
    }),
  }),
  async (req, res) => {
    const showEmail = emailsFor(req);
    const found = await searchEverything(req.query.q, {
      people: req.permissions.has('users.view'),
      spaces: req.permissions.has('spaces.view'),
      staffPermissionKeys: STAFF_PERMISSION_KEYS,
    });
    res.status(200).json({
      success: true,
      data: found.map((result) =>
        result.kind === 'space'
          ? { ...result, space: { ...result.space, email: showEmail(result.space.email) } }
          : result,
      ),
    });
  },
);

const TIMELINE_KINDS = {
  'users.view': ['account', 'sign_in'],
  'spaces.view': ['space_created', 'run', 'space_deleted'],
  'logs.view': ['action'],
  'hackatime.view': ['hackatime'],
};

const isTimeZone = (value) => {
  try {
    return /^[A-Za-z]/.test(value) && Boolean(new Intl.DateTimeFormat('en', { timeZone: value }));
  } catch {
    return false;
  }
};

const timelineQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).catch(50),
  tz: z.string().refine(isTimeZone).catch('UTC'),
});

router.get(
  '/users/:userId/timeline',
  requirePermission('users.view'),
  validate({ query: timelineQuery }),
  async (req, res) => {
    const target = await findTarget(req);
    const { cursor, limit, tz: timeZone } = req.query;
    const kinds = Object.entries(TIMELINE_KINDS)
      .filter(([permission]) => req.permissions.has(permission))
      .flatMap(([, shown]) => shown);
    const { entries, nextCursor: next } = await getTimeline(target.id, {
      kinds,
      cursor: readTimelineCursor(cursor),
      limit,
      timeZone,
    });
    res.status(200).json({ success: true, data: entries, next_cursor: next });
  },
);

const ownsNote = (req, note) => note.author_id === req.user.id;

const describeNote = (req, note) => ({
  id: note.id,
  text: note.text,
  created_at: note.created_at,
  author: note.author,
  space: note.space_id ? { id: note.space_id, name: note.space_name, type: note.space_type } : null,
  can_delete: Boolean(req.user.is_superadmin) || ownsNote(req, note),
});

router.get('/users/:userId/notes', requirePermission('users.view'), async (req, res) => {
  const target = await findTarget(req);
  const notes = await listUserNotes(target.id);
  res.status(200).json({ success: true, data: notes.map((note) => describeNote(req, note)) });
});

router.post(
  '/users/:userId/notes',
  requirePermission('users.view'),
  validate({ body: z.object({ text: noteText, space_id: integerId('Which space?').nullish() }) }),
  async (req, res) => {
    const target = await findTarget(req);
    const { text, space_id: spaceId = null } = req.body;

    if (spaceId && (await findSpaceById(spaceId))?.user_id !== target.id) {
      throw new BadRequest("That space isn't theirs");
    }

    const note = await addUserNote({ userId: target.id, spaceId, authorId: req.user.id, text });
    await logAdminAction(req.user, 'user.note_add', { targetUser: target, targetSpaceId: spaceId });

    res.status(201).json({ success: true, data: describeNote(req, note) });
  },
);

router.delete('/users/:userId/notes/:noteId', requirePermission('users.view'), async (req, res) => {
  const target = await findTarget(req);
  const note = await findUserNote(target.id, req.params.noteId);
  if (!note) {
    throw new NotFound('That note was already deleted');
  }
  if (!req.user.is_superadmin && !ownsNote(req, note)) {
    throw new Forbidden("Only superadmins can delete other people's notes");
  }

  if (await deleteUserNote(note.id)) {
    await logAdminAction(req.user, 'user.note_delete', {
      targetUser: target,
      targetSpaceId: note.space_id,
      details: ownsNote(req, note) ? null : { author: note.author },
    });
  }

  res.status(200).json({ success: true, message: 'Note deleted' });
});

const limit = (label, max, min = 0) => {
  const message = `${label} must be a whole number from ${min} to ${max}`;
  return z.coerce.number(message).int(message).min(min, message).max(max, message).optional();
};

const userLimits = z.object({
  max_spaces: limit('Max spaces', 100),
  max_running: limit('Max running spaces', 10),
  max_storage_gb: limit('Max storage in GB', 1000, 1),
});

route(['patch', '/users/:userId'], ['post', '/users/:userId/update'])(
  requirePermission('users.limits'),
  validate({ body: userLimits }),
  async (req, res) => {
    const target = await findTarget(req);

    const updates = Object.fromEntries(Object.entries(req.body).filter(([, value]) => value !== undefined));
    if (Object.keys(updates).length === 0) {
      throw new BadRequest('Nothing to update');
    }

    const updatedUser = await updateUserReturning(target.id, updates, [
      'id',
      'email',
      'username',
      'max_spaces',
      'max_running',
      'max_storage_gb',
      'is_superadmin',
    ]);

    await logAdminAction(req.user, 'user.limits', {
      targetUser: target,
      details: Object.fromEntries(
        Object.entries(updates).map(([field, value]) => [field, { from: target[field], to: value }]),
      ),
    });

    res.status(200).json({
      success: true,
      data: updatedUser,
    });
  },
);

const roleList = z.object({ roleIds: z.array(integerId('Pick roles from the list'), 'Pick roles from the list') });

route(['put', '/users/:userId/roles'], ['post', '/users/:userId/roles'])(
  requireSuperadmin,
  validate({ body: roleList }),
  async (req, res) => {
    const target = await findTarget(req);

    const { roleIds } = req.body;

    const wanted = await findRolesByIds(roleIds, ['id', 'name']);
    if (wanted.length !== new Set(roleIds).size) {
      throw new BadRequest('One of those roles no longer exists');
    }

    const current = await getUserRoles(target.id);
    const added = wanted.filter((role) => !current.some((existing) => existing.id === role.id));
    const removed = current.filter((role) => !roleIds.includes(role.id));
    if (!added.length && !removed.length) {
      throw new BadRequest('Nothing to change');
    }

    await replaceUserRoles(target.id, {
      removedIds: removed.map((role) => role.id),
      addedIds: added.map((role) => role.id),
    });

    await logAdminAction(req.user, 'user.roles', {
      targetUser: target,
      details: { added: added.map((role) => role.name), removed: removed.map((role) => role.name) },
    });
    if (removed.length) await dropLostAccess(req.user);

    const roles = (await getUserRoles(target.id)).map((role) => ({
      id: role.id,
      name: role.name,
      staff: isStaffRole(role),
    }));
    res.status(200).json({ success: true, message: 'Roles saved', data: { roles } });
  },
);

const roleChange = (message) => ({ roleId: integerId(message), granted: flag(message) });

router.post(
  '/users/:userId/grant-role',
  requireRoleGranting,
  validate({ body: z.object(roleChange('Pick a role to give or remove')) }),
  async (req, res) => {
    const { roleId, granted } = req.body;

    const role = await findRoleById(roleId);
    if (!role) {
      throw new NotFound('That role no longer exists');
    }
    if (!req.user.is_superadmin && (!req.grants.includes(role.id) || isStaffRole(role))) {
      throw new Forbidden("You can't give or remove that role");
    }

    const target = await findTarget(req);
    if (!req.user.is_superadmin && target.id === req.user.id) {
      throw new Forbidden("You can't change your own roles");
    }

    const has = Boolean(await findUserRole(target.id, role.id));
    if (has === granted) {
      throw new BadRequest(granted ? `They already have ${role.name}` : `They don't have ${role.name}`);
    }

    if (granted) {
      await addUserRoleIfMissing(target.id, role.id);
    } else {
      await removeUserRole(target.id, role.id);
      await dropLostAccess(req.user);
    }

    await logAdminAction(req.user, 'user.roles', {
      targetUser: target,
      details: granted ? { added: [role.name], removed: [] } : { added: [], removed: [role.name] },
    });

    const roles = (await getUserRoles(target.id)).map((item) => ({
      id: item.id,
      name: item.name,
      staff: isStaffRole(item),
    }));
    res.status(200).json({
      success: true,
      message: granted ? `Gave ${target.username} ${role.name}` : `Removed ${role.name} from ${target.username}`,
      data: { roles },
    });
  },
);

const canGiveRole = (req, role) => req.user.is_superadmin || (req.grants.includes(role.id) && !isStaffRole(role));

const givableRoles = async (req) => {
  const roles = await listRoles();
  return roles.filter((role) => canGiveRole(req, role)).map(({ id, name, description }) => ({ id, name, description }));
};

read('/role-invites')(requireRoleGranting, async (req, res) => {
  const roles = await givableRoles(req);
  res.status(200).json({ success: true, data: { roles, invites: await listInvites(roles.map((role) => role.id)) } });
});

const roleInvite = z.object({
  email: emailField('Enter a valid email', 'Enter a valid email'),
  ...roleChange('Pick a role'),
});

route(['put', '/role-invites'], ['post', '/role-invites/set'])(
  requireRoleGranting,
  validate({ body: roleInvite }),
  async (req, res) => {
    const { email, roleId, granted } = req.body;

    const role = await findRoleById(roleId);
    if (!role) {
      throw new NotFound('That role no longer exists');
    }
    if (!canGiveRole(req, role)) {
      throw new Forbidden("You can't give or remove that role");
    }

    const target = await findUserByEmailIgnoringCase(email);

    if (!target) {
      const waiting = await findInvite(email, role.id);
      if (granted) {
        if (waiting) throw new BadRequest(`${email} is already waiting for ${role.name}`);
        await insertInvite({ email, role_id: role.id, granted_by: req.user.id });
      } else {
        if (!waiting) throw new BadRequest(`${email} isn't waiting for ${role.name}`);
        await deleteInvite(waiting.id);
      }
      await logAdminAction(req.user, 'user.roles', {
        targetUser: { id: null, email },
        details: granted
          ? { added: [role.name], removed: [], waiting_for_login: true }
          : { added: [], removed: [role.name], waiting_for_login: true },
      });
      return res.status(200).json({
        success: true,
        message: granted
          ? `Nobody uses ${email} yet. They'll get ${role.name} when they first log in.`
          : `${email} won't get ${role.name} when they log in.`,
        data: { invites: await listInvites((await givableRoles(req)).map((item) => item.id)) },
      });
    }

    if (!req.user.is_superadmin && target.id === req.user.id) {
      throw new Forbidden("You can't change your own roles");
    }
    if (!(await canManageUser(req.user, target))) {
      throw new Forbidden(STAFF_ONLY_MESSAGE);
    }

    const has = Boolean(await findUserRole(target.id, role.id));
    if (has === granted) {
      throw new BadRequest(granted ? `${email} already has ${role.name}` : `${email} doesn't have ${role.name}`);
    }
    if (granted) {
      await addUserRoleIfMissing(target.id, role.id);
    } else {
      await removeUserRole(target.id, role.id);
      await dropLostAccess(req.user);
    }
    await logAdminAction(req.user, 'user.roles', {
      targetUser: target,
      details: granted ? { added: [role.name], removed: [] } : { added: [], removed: [role.name] },
    });
    res.status(200).json({
      success: true,
      message: granted ? `Gave ${email} ${role.name}` : `Removed ${role.name} from ${email}`,
      data: { invites: await listInvites((await givableRoles(req)).map((item) => item.id)) },
    });
  },
);

router.post(
  '/users/:userId/superadmin',
  requireSuperadmin,
  validate({ body: z.object({ is_superadmin: flag('Superadmin must be true or false') }) }),
  async (req, res) => {
    const target = await findTarget(req);

    if (target.id === req.user.id) {
      throw new BadRequest("You can't change your own superadmin");
    }
    if (Boolean(target.is_superadmin) === req.body.is_superadmin) {
      throw new BadRequest('Nothing to change');
    }

    const updatedUser = await updateUserReturning(target.id, { is_superadmin: req.body.is_superadmin }, [
      'id',
      'is_superadmin',
    ]);

    await logAdminAction(req.user, 'user.superadmin', {
      targetUser: target,
      details: { from: Boolean(target.is_superadmin), to: req.body.is_superadmin },
    });
    if (!req.body.is_superadmin) await dropLostAccess(req.user);

    res.status(200).json({
      success: true,
      message: req.body.is_superadmin ? 'They are now a superadmin' : 'Superadmin removed',
      data: updatedUser,
    });
  },
);

router.post(
  '/users/:userId/beta',
  requirePermission('beta.manage'),
  validate({ body: z.object({ beta_access: flag('Beta access must be true or false') }) }),
  async (req, res) => {
    const target = await findTarget(req);

    const updatedUser = await updateUserReturning(target.id, { beta_access: req.body.beta_access }, [
      'id',
      'beta_access',
    ]);

    await logAdminAction(req.user, 'user.beta', {
      targetUser: target,
      details: { from: Boolean(target.beta_access), to: req.body.beta_access },
    });

    res.status(200).json({
      success: true,
      message: req.body.beta_access ? 'Beta access given' : 'Beta access removed',
      data: updatedUser,
    });
  },
);

router.post('/users/:userId/sign-out', requirePermission('users.sign_out'), async (req, res) => {
  const target = await findTarget(req);

  const sessions = await endSessions(deleteAllUserSessions(target.id));
  const mcpTokens = await deleteUserMcpTokens(target.id);

  await logAdminAction(req.user, 'user.sign_out', {
    targetUser: target,
    details: { sessions, ...(mcpTokens ? { mcp_tokens: mcpTokens } : {}) },
  });

  res.status(200).json({
    success: true,
    message: `Signed out of ${plural(sessions, 'device')}${mcpTokens ? ` and revoked ${plural(mcpTokens, 'MCP token')}` : ''}`,
  });
});

const stopRunningSpaces = async (userId, reason) => {
  const running = await listRunningSpaceIds(userId);
  const results = await Promise.allSettled(running.map((space) => adminStopSpace(space.id, { reason })));
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      logger.error(`Error stopping space ${running[index].id}`, { err: result.reason });
    }
  });
  const idsWhere = (status) => running.filter((space, index) => results[index].status === status).map(({ id }) => id);
  return { stopped: idsWhere('fulfilled'), failed: idsWhere('rejected') };
};

router.post('/users/:userId/stop-spaces', requirePermission('users.stop_spaces'), async (req, res) => {
  const target = await findTarget(req);

  const { stopped } = await stopRunningSpaces(target.id, 'admin');

  await logAdminAction(req.user, 'user.stop_spaces', { targetUser: target, details: { spaces: stopped } });

  res.status(200).json({
    success: true,
    message: `Stopped ${stopped.length} space${stopped.length === 1 ? '' : 's'}`,
  });
});

router.post(
  '/users/:userId/suspend',
  requirePermission('users.suspend'),
  validate({ body: z.object({ reason: reasonField.min(1, 'Give a reason') }) }),
  async (req, res) => {
    const target = await findTarget(req);
    const { reason } = req.body;

    if (target.id === req.user.id) {
      throw new BadRequest("You can't suspend your own account");
    }
    if (target.is_superadmin) {
      throw new BadRequest('Remove superadmin before suspending this account');
    }

    const suspended = await markSuspended(target, { reason, actorId: req.user.id });
    if (!suspended) {
      throw new BadRequest('This account is already suspended');
    }

    const sessions = await endSessions(deleteAllUserSessions(target.id));
    const mcpTokens = await deleteUserMcpTokens(target.id);
    const { stopped, failed } = await stopRunningSpaces(target.id, 'suspended');

    await logAdminAction(req.user, 'user.suspend', {
      targetUser: target,
      details: {
        sessions,
        spaces: stopped,
        ...(mcpTokens ? { mcp_tokens: mcpTokens } : {}),
        ...(failed.length ? { failed_spaces: failed } : {}),
      },
      reason,
    });

    res.status(200).json({
      success: true,
      message: [
        `Suspended. Signed out of ${plural(sessions, 'device')} and stopped ${plural(stopped.length, 'space')}.`,
        failed.length ? `Couldn't stop ${plural(failed.length, 'space')} yet; it's tried again every 5 minutes.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      data: { ...suspended, runningCount: failed.length },
    });
  },
);

router.post('/users/:userId/unsuspend', requirePermission('users.suspend'), async (req, res) => {
  const target = await findTarget(req);

  const restored = await clearSuspension(target.id);
  if (!restored) {
    throw new BadRequest("This account isn't suspended");
  }

  await logAdminAction(req.user, 'user.unsuspend', {
    targetUser: target,
    details: { suspended_reason: target.suspended_reason },
  });

  res.status(200).json({ success: true, message: 'They can sign in and use their spaces again.', data: restored });
});

router.get('/blocked-sign-ins', requirePermission('users.suspend'), async (req, res) => {
  res.status(200).json({ success: true, data: await listBlockedSignIns() });
});

router.delete('/blocked-sign-ins/:blockId', requirePermission('users.suspend'), async (req, res) => {
  const removed = await deleteBlockedSignIn(req.params.blockId);
  if (!removed) {
    throw new NotFound('That block was already removed');
  }
  await logAdminAction(req.user, 'user.unblock', { details: { label: removed.label, blocked_for: removed.reason } });
  res.status(200).json({ success: true, message: 'They can sign up again.' });
});

route(['delete', '/users/:userId'], ['post', '/users/:userId/delete'])(
  requirePermission('users.delete'),
  async (req, res) => {
    const target = await findTarget(req);

    if (target.id === req.user.id) {
      throw new BadRequest("You can't delete your own account here");
    }
    if (target.is_superadmin) {
      throw new BadRequest('Remove superadmin before deleting this user');
    }

    const userSpaces = await listUserSpaceSummaries(target.id);

    const failed = [];
    for (const space of userSpaces) {
      try {
        await adminDeleteSpace(space.id);
      } catch (error) {
        logger.error(`Error deleting space ${space.id}`, { err: error });
        failed.push(space.id);
      }
    }

    await logAdminAction(req.user, 'user.delete', {
      targetUser: target,
      details: {
        username: target.username,
        spaces: userSpaces,
        ...(target.suspended_at ? { sign_in_blocked: true } : {}),
        ...(failed.length ? { failed_spaces: failed, account_kept: true } : {}),
      },
    });

    if (failed.length) {
      throw new BadGateway(
        `Couldn't delete space${failed.length === 1 ? '' : 's'} ${failed.map((id) => `#${id}`).join(', ')}, so the account was kept. Try again.`,
      );
    }

    if (target.suspended_at) await keepBlockAfterDeletion(target.id);
    await pseudonymizeAuditTrail(target);
    await deleteUser(target.id);
    await dropLostAccess(req.user);

    res.status(200).json({
      success: true,
      message: 'User and associated spaces deleted',
    });
  },
);

const hackatimeFilters = z.object({
  days: z
    .any()
    .optional()
    .transform((value) => (value === null || value === 'all' ? null : dayRange([7, 30, 90], 30).parse(value))),
  type: z
    .any()
    .optional()
    .transform((value) => (hackatimeReportTypes().includes(value) ? value : null)),
});

read('/hackatime')(requirePermission('hackatime.view'), validateInput(hackatimeFilters), async (req, res) => {
  const { days, type } = req.input;
  const report = await getHackatimeReport({ days, type });
  const showEmail = emailsFor(req);
  res.status(200).json({
    success: true,
    data: { ...report, users: report.users?.map((user) => ({ ...user, email: showEmail(user.email) })) },
  });
});

const recalculation = z.object({
  afterId: z.coerce.number().int().min(0).catch(0),
});

router.post('/hackatime/recalculate', requireSuperadmin, validate({ body: recalculation }), async (req, res) => {
  if (!hackatimeConfigured()) {
    throw new BadRequest('Add HACKATIME_ADMIN_KEY in Vercel first');
  }

  const { afterId } = req.body;
  if (afterId === 0) await logAdminAction(req.user, 'hackatime.recalculate', {});
  res.status(200).json({ success: true, data: await recalculateSpacesActivity({ afterId }) });
});

read('/templates')(requirePermission('templates.manage'), async (req, res) => {
  res.status(200).json({ success: true, data: await listTemplates(spaceConfigs) });
});

router.post(
  '/my-spaces/:spaceId/run',
  requireStaff,
  validate({
    body: z.object({
      command: z.string('Command must be text').trim().min(1, 'Command is required').max(10000),
      sudo: z.boolean('Sudo must be true or false').default(false),
      timeoutSeconds: z.number().int().min(1).max(300).default(60),
    }),
  }),
  async (req, res) => {
    const space = await findOwnedSpace(req.user.id, req.params.spaceId);
    if (!space) throw new NotFound('Space not found, or it is not yours');
    if (space.locked_at) throw new Conflict('This space is locked');
    if (!space.running || isBusy(space)) throw new Conflict('Start the space first');
    const sandbox = await findSandbox(space.sandbox_name);
    if (!sandbox) throw new NotFound("This space's machine could not be found");

    const { command, sudo, timeoutSeconds } = req.body;
    const result = await runInSpace(sandbox, command, { sudo, timeoutMs: timeoutSeconds * 1000 });
    await logAdminAction(req.user, 'space.run_command', {
      targetSpaceId: space.id,
      details: { command, sudo, exitCode: result.exitCode },
    });
    res.status(200).json({ success: true, data: result });
  },
);

read('/space-types')(requirePermission('templates.manage'), async (req, res) => {
  res.status(200).json({ success: true, data: await listSpaceTypes(spaceConfigs) });
});

read('/desktop-images')(requirePermission('templates.manage'), async (req, res) => {
  res.status(200).json({ success: true, data: { forEveryone: await desktopImagesForEveryone() } });
});

router.post(
  '/desktop-images/for-everyone',
  requirePermission('templates.manage'),
  validate({ body: z.object({ enabled: flag('Enabled must be true or false') }) }),
  async (req, res) => {
    const { enabled } = req.body;
    const from = await desktopImagesForEveryone();
    if (from !== enabled) {
      await setDesktopImagesForEveryone(enabled, { userId: req.user.id });
      await logAdminAction(req.user, 'desktop_images.for_everyone', { details: { from, to: enabled } });
    }

    res.status(200).json({
      success: true,
      message: enabled
        ? 'Everyone now gets desktop app types whose prebuilt image is on, and their old spaces move over when they next start'
        : 'Only people with beta access get desktop app types from their prebuilt image now',
      data: { forEveryone: enabled },
    });
  },
);

router.post(
  '/space-types/:type/beta',
  requirePermissions('templates.manage', 'beta.manage'),
  validate({ body: z.object({ beta: flag('Beta must be true or false') }) }),
  async (req, res) => {
    const { type } = req.params;
    const config = Object.hasOwn(spaceConfigs, type) ? spaceConfigs[type] : null;
    if (!config) throw new NotFound('Space type not found');

    const from = isBeta(type, await betaOverrides());
    const { beta } = req.body;
    if (from !== beta) {
      await setTypeBeta(type, beta, { codeDefault: Boolean(config.beta), userId: req.user.id });
      await logAdminAction(req.user, 'space_type.beta', { details: { type, title: config.title, from, to: beta } });
    }

    res.status(200).json({
      success: true,
      message: beta ? `${config.title} is now in beta` : `${config.title} is now available to everyone`,
      data: await listSpaceTypes(spaceConfigs),
    });
  },
);

router.post(
  '/templates/rebuild',
  requirePermission('templates.manage'),
  validate({
    body: z.object({
      type: z.string().nullable().catch(null),
      wait: flag('Wait must be true or false').default(true),
    }),
  }),
  async (req, res) => {
    const only = req.body.type || null;
    if (only && !hasTemplates(spaceConfigs[only])) {
      throw new BadRequest('This space type has no templates');
    }
    if (!req.body.wait) {
      await startRebuild(spaceConfigs, { only, user: req.user });
      res.status(202).json({
        success: true,
        message: `Rebuilding ${only ? `the ${spaceConfigs[only].title} templates` : 'every template'}. It takes a few minutes, and the result goes in the admin log.`,
      });
      return;
    }
    const results = await rebuildAndLog(spaceConfigs, { only, user: req.user });
    const ok = results.every((result) => result.ok);
    res.status(ok ? 200 : 502).json({
      success: ok,
      ...(ok
        ? {}
        : {
            message: 'Some templates failed to rebuild',
            error: 'Some templates failed to rebuild',
            requestId: req.id,
          }),
      data: { results, templates: await listTemplates(spaceConfigs), types: await listSpaceTypes(spaceConfigs) },
    });
  },
);

router.get('/orphan-snapshots', requireSuperadmin, async (req, res) => {
  res.status(200).json({ success: true, data: await countOrphanSnapshots() });
});

router.post('/orphan-snapshots/delete', requireSuperadmin, async (req, res) => {
  const result = await deleteOrphanSnapshots();
  await logAdminAction(req.user, 'snapshots.delete_orphans', { details: result });
  res.status(200).json({ success: true, data: result });
});

router.post(
  '/space-types/:type/prebuilt-image',
  requirePermission('templates.manage'),
  validate({ body: z.object({ enabled: flag('Enabled must be true or false') }) }),
  async (req, res) => {
    const { type } = req.params;
    const config = Object.hasOwn(spaceConfigs, type) ? spaceConfigs[type] : null;
    if (!config) throw new NotFound('Space type not found');
    if (!config.prebuiltImage) throw new BadRequest('This space type has no prebuilt image');
    if (config.imageOnly) throw new BadRequest(`${config.title} always starts from its image`);

    const { enabled } = req.body;
    const from = await usesPrebuiltImage(type);
    if (from !== enabled) {
      await setTypePrebuiltImage(type, enabled, { userId: req.user.id });
      await logAdminAction(req.user, 'space_type.prebuilt_image', {
        details: { type, title: config.title, image: config.prebuiltImage, from, to: enabled },
      });
    }

    res.status(200).json({
      success: true,
      message: enabled
        ? `New ${config.title} spaces${config.kind === 'gui' ? ' made by people who get desktop images' : ''} now start from ${config.prebuiltImage}`
        : `New ${config.title} spaces now install everything when created`,
      data: await listSpaceTypes(spaceConfigs),
    });
  },
);

const optionalFilter = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .catch(null);

const logFilters = z.object({
  limit: z
    .any()
    .optional()
    .transform((value) => Math.min(Math.max(Math.trunc(Number(value)) || 100, 1), 500)),
  before: z.coerce.number().int().positive().nullable().catch(null),
  action: optionalFilter(100),
  search: optionalFilter(254),
});

read('/logs')(requirePermission('logs.view'), validateInput(logFilters), async (req, res) => {
  const { limit, before, action, search } = req.input;

  const [entries, actions] = await Promise.all([
    getAdminActions({ limit, before, action, search }),
    getAdminActionTypes(),
  ]);
  const showEmail = emailsFor(req);

  res.status(200).json({
    success: true,
    data: {
      entries: entries.map((entry) => ({
        ...entry,
        actor_email: showEmail(entry.actor_email),
        target_email: showEmail(entry.target_email),
      })),
      actions,
      hasMore: entries.length === limit,
    },
  });
});

route(['delete', '/spaces/:spaceId'], ['post', '/spaces/:spaceId/delete'])(
  requirePermission('spaces.delete'),
  async (req, res) => {
    const space = await findSpaceById(req.params.spaceId);
    if (!space) {
      throw new NotFound('Space not found');
    }

    const owner = await findUserById(space.user_id);
    if (!(await canManageUser(req.user, owner))) {
      throw new Forbidden(STAFF_ONLY_MESSAGE);
    }

    await logAdminAction(req.user, 'space.delete', {
      targetUser: owner,
      targetSpaceId: space.id,
      details: { name: space.name, type: space.type, sandbox: space.sandbox_name },
    });

    await adminDeleteSpace(space.id);

    res.status(200).json({
      success: true,
      message: 'Space deleted successfully',
    });
  },
);

export default router;
