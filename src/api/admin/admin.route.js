import express from 'express';
import pg from '../../utils/db.js';
import { requirePermission, requireSuperadmin, requireRoleGranting } from '../../middlewares/admin.middleware.js';
import { getUserRoles, canManageUser, STAFF_ONLY_MESSAGE, STAFF_PERMISSION_KEYS, isStaffRole } from '../../utils/permissions.js';
import { adminDeleteSpace, adminStopSpace } from '../../modules/spaces/lifecycle.service.js';
import { spaceConfigs } from '../../modules/spaces/catalog.js';
import { listTemplates, rebuildTemplates, listSpaceTypes } from '../../utils/templates.js';
import { getHackatimeReport, hackatimeReportTypes, hackatimeConfigured, startHetznerImport, continueHetznerImport, hetznerImportProgress, retryFailedHetznerImports, recalculateSpacesActivity, restartHetznerImport } from '../../utils/hackatime.js';
import { getSandboxStats } from '../../utils/sandboxes.js';
import { getUsage } from '../../utils/space-runs.js';
import { getStats } from '../../utils/stats.js';
import { logAdminAction, getAdminActions, getAdminActionTypes } from '../../utils/admin-log.js';
import { BadRequest, Forbidden, NotFound } from '../../lib/errors.js';

const router = express.Router();

const INACTIVE_DAYS = 90;

const findTarget = async (req) => {
  const target = await pg('users').where('id', req.params.userId).first();
  if (!target) {
    throw new NotFound('User not found');
  }
  if (!(await canManageUser(req.user, target))) {
    throw new Forbidden(STAFF_ONLY_MESSAGE);
  }
  return target;
};

router.post('/analytics', requirePermission('stats.view'), async (req, res) => {
  const [userCount] = await pg('users').count('id as count');
  const [spaceCount] = await pg('spaces').count('id as count');
  const [activeSpaces] = await pg('spaces')
    .where('running', true)
    .count('id as count');
  const [inactiveSpaces] = await pg('spaces')
    .where('running', false)
    .whereRaw('COALESCE(last_opened_at, started_at, created_at) < ?', [
      new Date(Date.now() - INACTIVE_DAYS * 24 * 60 * 60 * 1000)
    ])
    .count('id as count');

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
  const users = await pg('users')
    .leftJoin('spaces', 'spaces.user_id', 'users.id')
    .select(
      'users.id',
      'users.email',
      'users.username',
      'users.max_spaces',
      'users.max_running',
      'users.beta_access',
      'users.is_superadmin',
      pg.raw(`coalesce((select json_agg(json_build_object('id', r.id, 'name', r.name, 'staff', (r.permissions && ?::text[]) or cardinality(r.grants) > 0) order by r.name) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = users.id), '[]'::json) as roles`, [STAFF_PERMISSION_KEYS]),
      'users.hackclub_verification_status',
      pg.raw('users.hackclub_id is not null as hackclub_linked'),
      pg.raw('users.password_hash is not null as has_password'),
      pg.raw("exists (select 1 from user_club_memberships m where m.user_id = users.id and m.role = 'leader') as club_leader"),
      pg.raw('exists (select 1 from user_club_memberships m where m.user_id = users.id) as in_club'),
      pg.raw('count(spaces.id)::int as "spaceCount"'),
      pg.raw('(count(spaces.id) filter (where spaces.running))::int as "runningCount"'),
      pg.raw('max(coalesce(spaces.last_opened_at, spaces.started_at)) as last_active')
    )
    .groupBy('users.id')
    .orderBy('users.id', 'desc');

  res.status(200).json({
    success: true,
    data: users
  });
});

router.post('/spaces', requirePermission('spaces.view'), async (req, res) => {
  const spaces = await pg('spaces')
    .select('spaces.id', 'spaces.type', 'spaces.container_id', 'spaces.running', 'spaces.started_at', 'spaces.last_opened_at', 'spaces.created_at', 'spaces.name', 'spaces.is_favorite', 'spaces.locked_at', 'spaces.locked_reason', 'spaces.hackatime_excluded', 'spaces.user_id', 'users.username', 'users.email')
    .join('users', 'spaces.user_id', 'users.id')
    .where('spaces.creating', false)
    .orderBy('spaces.id', 'desc');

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

  const [updatedUser] = await pg('users')
    .where('id', target.id)
    .update(updates)
    .returning(['id', 'email', 'username', 'max_spaces', 'max_running', 'is_superadmin']);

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

  const wanted = await pg('roles').whereIn('id', roleIds).select('id', 'name');
  if (wanted.length !== new Set(roleIds).size) {
    throw new BadRequest('One of those roles no longer exists');
  }

  const current = await getUserRoles(target.id);
  const added = wanted.filter((role) => !current.some((existing) => existing.id === role.id));
  const removed = current.filter((role) => !roleIds.includes(role.id));
  if (!added.length && !removed.length) {
    throw new BadRequest('Nothing to change');
  }

  await pg.transaction(async (trx) => {
    if (removed.length) {
      await trx('user_roles').where('user_id', target.id).whereIn('role_id', removed.map((role) => role.id)).delete();
    }
    if (added.length) {
      await trx('user_roles').insert(added.map((role) => ({ user_id: target.id, role_id: role.id })));
    }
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

  const role = await pg('roles').where('id', roleId).first();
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

  const has = Boolean(await pg('user_roles').where({ user_id: target.id, role_id: role.id }).first());
  if (has === granted) {
    throw new BadRequest(granted ? `They already have ${role.name}` : `They don't have ${role.name}`);
  }

  if (granted) {
    await pg('user_roles').insert({ user_id: target.id, role_id: role.id }).onConflict(['user_id', 'role_id']).ignore();
  } else {
    await pg('user_roles').where({ user_id: target.id, role_id: role.id }).delete();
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
  const roles = await pg('roles').select('id', 'name', 'description', 'permissions', 'grants').orderBy('name');
  return roles.filter((role) => canGiveRole(req, role)).map(({ id, name, description }) => ({ id, name, description }));
};

const listInvites = (roleIds) => pg('role_invites')
  .join('roles', 'roles.id', 'role_invites.role_id')
  .leftJoin('users', 'users.id', 'role_invites.granted_by')
  .whereIn('role_invites.role_id', roleIds)
  .select('role_invites.id', 'role_invites.email', 'role_invites.created_at', 'roles.id as role_id', 'roles.name as role_name', 'users.username as granted_by')
  .orderBy('role_invites.created_at', 'desc');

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

  const role = await pg('roles').where('id', roleId).first();
  if (!role) {
    throw new NotFound('That role no longer exists');
  }
  if (!canGiveRole(req, role)) {
    throw new Forbidden("You can't give or remove that role");
  }

  const target = await pg('users').whereRaw('lower(email) = ?', [email]).first();

  if (!target) {
    const waiting = await pg('role_invites').where({ email, role_id: role.id }).first();
    if (granted) {
      if (waiting) throw new BadRequest(`${email} is already waiting for ${role.name}`);
      await pg('role_invites').insert({ email, role_id: role.id, granted_by: req.user.id });
    } else {
      if (!waiting) throw new BadRequest(`${email} isn't waiting for ${role.name}`);
      await pg('role_invites').where('id', waiting.id).delete();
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

  const has = Boolean(await pg('user_roles').where({ user_id: target.id, role_id: role.id }).first());
  if (has === granted) {
    throw new BadRequest(granted ? `${email} already has ${role.name}` : `${email} doesn't have ${role.name}`);
  }
  if (granted) {
    await pg('user_roles').insert({ user_id: target.id, role_id: role.id }).onConflict(['user_id', 'role_id']).ignore();
  } else {
    await pg('user_roles').where({ user_id: target.id, role_id: role.id }).delete();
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

  const [updatedUser] = await pg('users')
    .where('id', target.id)
    .update({ is_superadmin: req.body.is_superadmin })
    .returning(['id', 'is_superadmin']);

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

  const [updatedUser] = await pg('users')
    .where('id', target.id)
    .update({ beta_access: req.body.beta_access })
    .returning(['id', 'beta_access']);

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

  const sessions = await pg('sessions').where('user_id', target.id).delete();

  await logAdminAction(req.user, 'user.sign_out', { targetUser: target, details: { sessions } });

  res.status(200).json({
    success: true,
    message: `Signed out of ${sessions} device${sessions === 1 ? '' : 's'}`
  });
});

router.post('/users/:userId/stop-spaces', requirePermission('users.stop_spaces'), async (req, res) => {
  const target = await findTarget(req);

  const running = await pg('spaces').where({ user_id: target.id, running: true }).select('id');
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

  const userSpaces = await pg('spaces').where('user_id', target.id).select('id', 'name', 'type');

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

  await pg('users').where('id', target.id).delete();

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
  const space = await pg('spaces').where('id', req.params.spaceId).first();
  if (!space) {
    throw new NotFound('Space not found');
  }

  const owner = await pg('users').where('id', space.user_id).first();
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
