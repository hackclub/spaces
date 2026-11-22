import express from 'express';
import { requirePermission, requireSuperadmin, requireRoleGranting } from './admin.middleware.js';
import { getUserRoles, canManageUser, STAFF_ONLY_MESSAGE, STAFF_PERMISSION_KEYS, isStaffRole } from '../roles/permissions.service.js';
import { adminDeleteSpace, adminStopSpace } from '../spaces/lifecycle.service.js';
import { spaceConfigs } from '../spaces/catalog.js';
import { findSpaceById } from '../spaces/spaces.repo.js';
import { listTemplates, rebuildTemplates, listSpaceTypes } from '../spaces/templates.service.js';
import { getHackatimeReport, hackatimeReportTypes, hackatimeConfigured, startHetznerImport, continueHetznerImport, hetznerImportProgress, retryFailedHetznerImports, recalculateSpacesActivity, restartHetznerImport } from '../hackatime/activity.service.js';
import { getSandboxStats } from '../../integrations/vercel-sandbox.js';
import { getUsage } from '../spaces/space-runs.repo.js';
import { getStats } from './stats.repo.js';
import { logAdminAction, getAdminActions, getAdminActionTypes } from './admin-log.repo.js';
import { BadRequest, Forbidden, NotFound } from '../../lib/errors.js';
import { findUserById } from '../users/users.repo.js';
import { deleteAllUserSessions } from '../sessions/sessions.repo.js';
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
  deleteInvite
} from '../roles/roles.repo.js';
import {
  countSpacesOverview,
  listUsersWithActivity,
  listSpacesWithOwners,
  updateUserReturning,
  findUserByEmailIgnoringCase,
  listRunningSpaceIds,
  listUserSpaceSummaries,
  deleteUser
} from './admin.repo.js';

const router = express.Router();

const INACTIVE_DAYS = 90;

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

router.post('/analytics', requirePermission('stats.view'), async (req, res) => {
  const { userCount, spaceCount, activeSpaces, inactiveSpaces } = await countSpacesOverview(
    new Date(Date.now() - INACTIVE_DAYS * 24 * 60 * 60 * 1000)
  );

  res.status(200).json({
    success: true,
    data: {
      totalUsers: parseInt(userCount.count),
      totalSpaces: parseInt(spaceCount.count),
      activeSpaces: parseInt(activeSpaces.count),
      inactiveSpaces: parseInt(inactiveSpaces.count),
      inactiveDays: INACTIVE_DAYS
    }
  });
});

router.post('/usage', requirePermission('usage.view'), async (req, res) => {
  const days = [1, 7, 30].includes(Number(req.body?.days)) ? Number(req.body.days) : 7;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  res.status(200).json({
    success: true,
    data: {
      days,
      users: await getUsage(since)
    }
  });
});

router.post('/stats', requirePermission('stats.view'), async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.body?.days)) ? Number(req.body.days) : 30;

  res.status(200).json({
    success: true,
    data: await getStats(days)
  });
});

router.post('/sandbox-stats', requirePermission('sandbox.view'), async (req, res) => {
  res.status(200).json({
    success: true,
    data: await getSandboxStats()
  });
});

router.post('/users', requirePermission('users.view'), async (req, res) => {
  const users = await listUsersWithActivity(STAFF_PERMISSION_KEYS);

  res.status(200).json({
    success: true,
    data: users
  });
});

router.post('/spaces', requirePermission('spaces.view'), async (req, res) => {
  const spaces = await listSpacesWithOwners();

  res.status(200).json({
    success: true,
    data: spaces
  });
});

router.post('/users/:userId/update', requirePermission('users.limits'), async (req, res) => {
  const target = await findTarget(req);

  const limits = {
    max_spaces: { max: 100, label: 'Max spaces' },
    max_running: { max: 10, label: 'Max running spaces' }
  };
  const updates = {};
  for (const [field, { max, label }] of Object.entries(limits)) {
    if (req.body[field] === undefined) continue;
    const value = Number(req.body[field]);
    if (!Number.isInteger(value) || value < 0 || value > max) {
      throw new BadRequest(`${label} must be a whole number from 0 to ${max}`);
    }
    updates[field] = value;
  }
  if (Object.keys(updates).length === 0) {
    throw new BadRequest('Nothing to update');
  }

  const updatedUser = await updateUserReturning(target.id, updates, ['id', 'email', 'username', 'max_spaces', 'max_running', 'is_superadmin']);

  await logAdminAction(req.user, 'user.limits', {
    targetUser: target,
    details: Object.fromEntries(Object.entries(updates).map(([field, value]) => [field, { from: target[field], to: value }]))
  });

  res.status(200).json({
    success: true,
    data: updatedUser
  });
});

router.post('/users/:userId/roles', requireSuperadmin, async (req, res) => {
  const target = await findTarget(req);

  const roleIds = req.body?.roleIds;
  if (!Array.isArray(roleIds) || !roleIds.every(Number.isInteger)) {
    throw new BadRequest('Pick roles from the list');
  }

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
    addedIds: added.map((role) => role.id)
  });

  await logAdminAction(req.user, 'user.roles', {
    targetUser: target,
    details: { added: added.map((role) => role.name), removed: removed.map((role) => role.name) }
  });

  const roles = (await getUserRoles(target.id)).map((role) => ({ id: role.id, name: role.name, staff: isStaffRole(role) }));
  res.status(200).json({ success: true, message: 'Roles saved', data: { roles } });
});

router.post('/users/:userId/grant-role', requireRoleGranting, async (req, res) => {
  const roleId = req.body?.roleId;
  const granted = req.body?.granted;
  if (!Number.isInteger(roleId) || typeof granted !== 'boolean') {
    throw new BadRequest('Pick a role to give or remove');
  }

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
  }

  await logAdminAction(req.user, 'user.roles', {
    targetUser: target,
    details: granted ? { added: [role.name], removed: [] } : { added: [], removed: [role.name] }
  });

  const roles = (await getUserRoles(target.id)).map((item) => ({ id: item.id, name: item.name, staff: isStaffRole(item) }));
  res.status(200).json({ success: true, message: granted ? `Gave ${target.username} ${role.name}` : `Removed ${role.name} from ${target.username}`, data: { roles } });
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const canGiveRole = (req, role) => req.user.is_superadmin || (req.grants.includes(role.id) && !isStaffRole(role));

const givableRoles = async (req) => {
  const roles = await listRoles();
  return roles.filter((role) => canGiveRole(req, role)).map(({ id, name, description }) => ({ id, name, description }));
};

router.post('/role-invites', requireRoleGranting, async (req, res) => {
  const roles = await givableRoles(req);
  res.status(200).json({ success: true, data: { roles, invites: await listInvites(roles.map((role) => role.id)) } });
});

router.post('/role-invites/set', requireRoleGranting, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const roleId = req.body?.roleId;
  const granted = req.body?.granted;
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new BadRequest('Enter a valid email');
  }
  if (!Number.isInteger(roleId) || typeof granted !== 'boolean') {
    throw new BadRequest('Pick a role');
  }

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
      details: granted ? { added: [role.name], removed: [], waiting_for_login: true } : { added: [], removed: [role.name], waiting_for_login: true }
    });
    return res.status(200).json({
      success: true,
      message: granted ? `Nobody uses ${email} yet. They'll get ${role.name} when they first log in.` : `${email} won't get ${role.name} when they log in.`,
      data: { invites: await listInvites((await givableRoles(req)).map((item) => item.id)) }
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
  }
  await logAdminAction(req.user, 'user.roles', {
    targetUser: target,
    details: granted ? { added: [role.name], removed: [] } : { added: [], removed: [role.name] }
  });
  res.status(200).json({
    success: true,
    message: granted ? `Gave ${email} ${role.name}` : `Removed ${role.name} from ${email}`,
    data: { invites: await listInvites((await givableRoles(req)).map((item) => item.id)) }
  });
});

router.post('/users/:userId/superadmin', requireSuperadmin, async (req, res) => {
  const target = await findTarget(req);

  if (target.id === req.user.id) {
    throw new BadRequest("You can't change your own superadmin");
  }
  if (typeof req.body?.is_superadmin !== 'boolean') {
    throw new BadRequest('Superadmin must be true or false');
  }
  if (Boolean(target.is_superadmin) === req.body.is_superadmin) {
    throw new BadRequest('Nothing to change');
  }

  const updatedUser = await updateUserReturning(target.id, { is_superadmin: req.body.is_superadmin }, ['id', 'is_superadmin']);

  await logAdminAction(req.user, 'user.superadmin', {
    targetUser: target,
    details: { from: Boolean(target.is_superadmin), to: req.body.is_superadmin }
  });

  res.status(200).json({
    success: true,
    message: req.body.is_superadmin ? 'They are now a superadmin' : 'Superadmin removed',
    data: updatedUser
  });
});

router.post('/users/:userId/beta', requirePermission('beta.manage'), async (req, res) => {
  const target = await findTarget(req);

  if (typeof req.body.beta_access !== 'boolean') {
    throw new BadRequest('Beta access must be true or false');
  }

  const updatedUser = await updateUserReturning(target.id, { beta_access: req.body.beta_access }, ['id', 'beta_access']);

  await logAdminAction(req.user, 'user.beta', {
    targetUser: target,
    details: { from: Boolean(target.beta_access), to: req.body.beta_access }
  });

  res.status(200).json({
    success: true,
    message: req.body.beta_access ? 'Beta access given' : 'Beta access removed',
    data: updatedUser
  });
});

router.post('/users/:userId/sign-out', requirePermission('users.sign_out'), async (req, res) => {
  const target = await findTarget(req);

  const sessions = await deleteAllUserSessions(target.id);

  await logAdminAction(req.user, 'user.sign_out', { targetUser: target, details: { sessions } });

  res.status(200).json({
    success: true,
    message: `Signed out of ${sessions} device${sessions === 1 ? '' : 's'}`
  });
});

router.post('/users/:userId/stop-spaces', requirePermission('users.stop_spaces'), async (req, res) => {
  const target = await findTarget(req);

  const running = await listRunningSpaceIds(target.id);
  const stopped = [];
  for (const space of running) {
    try {
      await adminStopSpace(space.id, { reason: 'admin' });
      stopped.push(space.id);
    } catch (error) {
      console.error(`Error stopping space ${space.id}:`, error);
    }
  }

  await logAdminAction(req.user, 'user.stop_spaces', { targetUser: target, details: { spaces: stopped } });

  res.status(200).json({
    success: true,
    message: `Stopped ${stopped.length} space${stopped.length === 1 ? '' : 's'}`
  });
});

router.post('/users/:userId/delete', requirePermission('users.delete'), async (req, res) => {
  const target = await findTarget(req);

  if (target.id === req.user.id) {
    throw new BadRequest("You can't delete your own account here");
  }
  if (target.is_superadmin) {
    throw new BadRequest('Remove superadmin before deleting this user');
  }

  const userSpaces = await listUserSpaceSummaries(target.id);

  await logAdminAction(req.user, 'user.delete', {
    targetUser: target,
    details: { username: target.username, spaces: userSpaces }
  });

  for (const space of userSpaces) {
    try {
      await adminDeleteSpace(space.id);
    } catch (error) {
      console.error(`Error deleting space ${space.id}:`, error);
    }
  }

  await deleteUser(target.id);

  res.status(200).json({
    success: true,
    message: 'User and associated spaces deleted'
  });
});

router.post('/hackatime', requirePermission('hackatime.view'), async (req, res) => {
  const days = req.body?.days === null ? null : [7, 30, 90].includes(Number(req.body?.days)) ? Number(req.body.days) : 30;
  const type = hackatimeReportTypes().includes(req.body?.type) ? req.body.type : null;
  res.status(200).json({ success: true, data: await getHackatimeReport({ days, type }) });
});

router.post('/hackatime/import', requireSuperadmin, async (req, res) => {
  if (!hackatimeConfigured()) {
    throw new BadRequest('Add HACKATIME_ADMIN_KEY in Vercel first');
  }

  const before = await hetznerImportProgress();
  if (!before.started) {
    const users = await startHetznerImport();
    await logAdminAction(req.user, 'hackatime.import', { details: { users } });
  } else if (req.body?.retryFailed === true) {
    await retryFailedHetznerImports();
  }

  const progress = await continueHetznerImport();
  res.status(200).json({ success: true, data: { progress } });
});

router.post('/hackatime/recalculate', requireSuperadmin, async (req, res) => {
  if (!hackatimeConfigured()) {
    throw new BadRequest('Add HACKATIME_ADMIN_KEY in Vercel first');
  }

  if (req.body?.phase === 'hetzner') {
    if (req.body?.restart === true) await restartHetznerImport();
    return res.status(200).json({ success: true, data: { phase: 'hetzner', progress: await continueHetznerImport() } });
  }

  const afterId = Number.parseInt(req.body?.afterId, 10) || 0;
  if (afterId === 0) await logAdminAction(req.user, 'hackatime.recalculate', {});
  res.status(200).json({ success: true, data: { phase: 'spaces', ...(await recalculateSpacesActivity({ afterId })) } });
});

router.post('/templates', requirePermission('templates.manage'), async (req, res) => {
  res.status(200).json({ success: true, data: await listTemplates(spaceConfigs) });
});

router.post('/space-types', requirePermission('templates.manage'), async (req, res) => {
  res.status(200).json({ success: true, data: await listSpaceTypes(spaceConfigs) });
});

router.post('/templates/rebuild', requirePermission('templates.manage'), async (req, res) => {
  const only = typeof req.body?.type === 'string' ? req.body.type : null;
  if (only && spaceConfigs[only]?.kind !== 'gui') {
    throw new BadRequest('Only desktop app types have templates');
  }
  const results = await rebuildTemplates(spaceConfigs, { force: true, only });
  await logAdminAction(req.user, 'rebuild_templates', {
    details: { templates: results.map(({ type, ok, error }) => (ok ? { type, ok } : { type, ok, error })) }
  });
  res.status(200).json({
    success: results.every((result) => result.ok),
    data: { results, templates: await listTemplates(spaceConfigs), types: await listSpaceTypes(spaceConfigs) }
  });
});

router.post('/logs', requirePermission('logs.view'), async (req, res) => {
  const limit = Math.min(Math.max(Number(req.body?.limit) || 100, 1), 500);
  const before = Number.isInteger(req.body?.before) ? req.body.before : null;
  const action = typeof req.body?.action === 'string' && req.body.action ? req.body.action : null;
  const search = typeof req.body?.search === 'string' && req.body.search.trim() ? req.body.search.trim() : null;

  const [entries, actions] = await Promise.all([
    getAdminActions({ limit, before, action, search }),
    getAdminActionTypes()
  ]);

  res.status(200).json({
    success: true,
    data: { entries, actions, hasMore: entries.length === limit }
  });
});

router.post('/spaces/:spaceId/delete', requirePermission('spaces.delete'), async (req, res) => {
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
    details: { name: space.name, type: space.type, sandbox: space.container_id }
  });

  await adminDeleteSpace(space.id);

  res.status(200).json({
    success: true,
    message: 'Space deleted successfully'
  });
});

export default router;
