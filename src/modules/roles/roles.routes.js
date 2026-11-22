import express from 'express';
import { requireSuperadmin } from '../admin/admin.middleware.js';
import { logAdminAction } from '../admin/admin-log.repo.js';
import { PERMISSIONS, cleanPermissions, isStaffRole } from './permissions.service.js';
import { BadRequest, NotFound } from '../../lib/errors.js';
import { findUserById } from '../users/users.repo.js';
import {
  listRolesWithMemberCounts,
  findRoleById,
  findOtherRoleByName,
  findRolesByIds,
  findRoleAccess,
  findRoleGivingRole,
  insertRole,
  updateRole,
  deleteRole,
  findAnyRoleMember,
  listRoleMembers,
  findUserRole,
  addUserRole,
  removeUserRole
} from './roles.repo.js';

const router = express.Router();

router.use(requireSuperadmin);

const MAX_NAME_LENGTH = 40;
const MAX_DESCRIPTION_LENGTH = 200;

const findRole = async (req) => {
  const role = await findRoleById(req.params.roleId);
  if (!role) {
    throw new NotFound('Role not found');
  }
  return role;
};

const readFields = async (req, { roleId = null, partial = false } = {}) => {
  const fields = {};

  if (!partial || req.body?.name !== undefined) {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > MAX_NAME_LENGTH) {
      throw new BadRequest(`Give the role a name, up to ${MAX_NAME_LENGTH} characters`);
    }
    const taken = await findOtherRoleByName(name, roleId);
    if (taken) {
      throw new BadRequest('Another role already has that name');
    }
    fields.name = name;
  }

  if (!partial || req.body?.description !== undefined) {
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      throw new BadRequest(`Keep the description under ${MAX_DESCRIPTION_LENGTH} characters`);
    }
    fields.description = description || null;
  }

  if (!partial || req.body?.permissions !== undefined) {
    fields.permissions = cleanPermissions(req.body?.permissions);
  }

  if (!partial || req.body?.grants !== undefined) {
    const wanted = Array.isArray(req.body?.grants) ? [...new Set(req.body.grants)] : [];
    if (!wanted.every(Number.isInteger) || (roleId !== null && wanted.includes(roleId))) {
      throw new BadRequest('Pick the roles this role can give from the list');
    }
    const found = wanted.length ? await findRolesByIds(wanted, ['id', 'name', 'permissions', 'grants']) : [];
    if (found.length !== wanted.length) {
      throw new BadRequest('One of those roles no longer exists');
    }
    const staff = found.find(isStaffRole);
    if (staff) {
      throw new BadRequest(`${staff.name} has staff permissions, so only superadmins can give it`);
    }
    fields.grants = wanted.sort((a, b) => a - b);
  }

  if (roleId !== null && (fields.permissions !== undefined || fields.grants !== undefined)) {
    const existing = await findRoleAccess(roleId);
    const givenBy = await findRoleGivingRole(roleId);
    if (givenBy && isStaffRole({ permissions: fields.permissions ?? existing?.permissions, grants: fields.grants ?? existing?.grants })) {
      throw new BadRequest(`${givenBy.name} can give this role, so it can't have staff permissions or give roles itself. Take it off ${givenBy.name} first.`);
    }
  }

  return fields;
};

router.post('/', async (req, res) => {
  res.status(200).json({ success: true, data: { roles: await listRolesWithMemberCounts(), permissions: PERMISSIONS } });
});

router.post('/create', async (req, res) => {
  const fields = await readFields(req);

  const role = await insertRole(fields);
  await logAdminAction(req.user, 'role.create', { details: { name: role.name, permissions: role.permissions, grants: role.grants } });

  res.status(200).json({ success: true, message: 'Role created', data: { ...role, memberCount: 0 } });
});

router.post('/:roleId/update', async (req, res) => {
  const role = await findRole(req);
  const fields = await readFields(req, { roleId: role.id, partial: true });

  const updated = await updateRole(role.id, fields);

  const before = role.permissions || [];
  const after = updated.permissions || [];
  await logAdminAction(req.user, 'role.update', {
    details: {
      name: updated.name,
      ...(role.name !== updated.name ? { renamed_from: role.name } : {}),
      added: after.filter((key) => !before.includes(key)),
      removed: before.filter((key) => !after.includes(key)),
      ...((role.grants || []).join() !== (updated.grants || []).join() ? { grants: { from: role.grants, to: updated.grants } } : {})
    }
  });

  res.status(200).json({ success: true, message: 'Role saved', data: updated });
});

router.post('/:roleId/delete', async (req, res) => {
  const role = await findRole(req);

  const member = await findAnyRoleMember(role.id);
  if (member) {
    throw new BadRequest('Remove everyone from this role before deleting it');
  }

  await deleteRole(role.id);
  await logAdminAction(req.user, 'role.delete', { details: { name: role.name, permissions: role.permissions } });

  res.status(200).json({ success: true, message: 'Role deleted' });
});

router.post('/:roleId/members', async (req, res) => {
  const role = await findRole(req);

  res.status(200).json({ success: true, data: await listRoleMembers(role.id) });
});

const changeMember = (adding) => async (req, res) => {
  const role = await findRole(req);

  const target = await findUserById(req.body?.userId);
  if (!target) {
    throw new NotFound('User not found');
  }

  const existing = await findUserRole(target.id, role.id);
  if (adding === Boolean(existing)) {
    throw new BadRequest(adding ? 'They already have this role' : "They don't have this role");
  }

  if (adding) {
    await addUserRole(target.id, role.id);
  } else {
    await removeUserRole(target.id, role.id);
  }

  await logAdminAction(req.user, 'user.roles', {
    targetUser: target,
    details: adding ? { added: [role.name], removed: [] } : { added: [], removed: [role.name] }
  });

  res.status(200).json({ success: true, message: adding ? `${target.username} added` : `${target.username} removed` });
};

router.post('/:roleId/members/add', changeMember(true));
router.post('/:roleId/members/remove', changeMember(false));

export default router;
