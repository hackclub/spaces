import express from 'express';
import { requireSuperadmin } from '../admin/admin.middleware.js';
import { logAdminAction } from '../admin/admin-log.repo.js';
import { PERMISSIONS, cleanPermissions, isStaffRole } from './permissions.service.js';
import { BadRequest, NotFound } from '../../lib/errors.js';
import { validate, idParam } from '../../lib/http/validate.js';
import { z, integerId } from '../../lib/schemas.js';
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
  removeUserRole,
} from './roles.repo.js';
import { cancelLostInvites } from './role-invites.service.js';

const router = express.Router();

router.param('roleId', idParam('Invalid role ID'));
router.param('userId', idParam('Invalid user ID'));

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

const NAME_MESSAGE = `Give the role a name, up to ${MAX_NAME_LENGTH} characters`;
const GRANTS_MESSAGE = 'Pick the roles this role can give from the list';

const roleFields = z.object({
  name: z.string(NAME_MESSAGE).trim().min(1, NAME_MESSAGE).max(MAX_NAME_LENGTH, NAME_MESSAGE),
  description: z
    .string()
    .trim()
    .max(MAX_DESCRIPTION_LENGTH, `Keep the description under ${MAX_DESCRIPTION_LENGTH} characters`)
    .nullish()
    .transform((value) => value || null),
  permissions: z.any().optional().transform(cleanPermissions),
  grants: z
    .array(integerId(GRANTS_MESSAGE), GRANTS_MESSAGE)
    .nullish()
    .transform((value) => [...new Set(value || [])]),
});

const readFields = async (req, { roleId = null } = {}) => {
  const fields = Object.fromEntries(Object.entries(req.body).filter(([, value]) => value !== undefined));

  if (fields.name !== undefined) {
    const taken = await findOtherRoleByName(fields.name, roleId);
    if (taken) {
      throw new BadRequest('Another role already has that name');
    }
  }

  if (fields.grants !== undefined) {
    const wanted = fields.grants;
    if (roleId !== null && wanted.includes(roleId)) {
      throw new BadRequest(GRANTS_MESSAGE);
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
    if (
      givenBy &&
      isStaffRole({
        permissions: fields.permissions ?? existing?.permissions,
        grants: fields.grants ?? existing?.grants,
      })
    ) {
      throw new BadRequest(
        `${givenBy.name} can give this role, so it can't have staff permissions or give roles itself. Take it off ${givenBy.name} first.`,
      );
    }
  }

  return fields;
};

const sendRoles = async (req, res) => {
  res.status(200).json({ success: true, data: { roles: await listRolesWithMemberCounts(), permissions: PERMISSIONS } });
};

router.get('/', sendRoles);
router.post('/', (req, res, next) => (Object.keys(req.body).length ? next() : sendRoles(req, res)));

const createRole = [
  validate({ body: roleFields }),
  async (req, res) => {
    const fields = await readFields(req);

    const role = await insertRole(fields);
    await logAdminAction(req.user, 'role.create', {
      details: { name: role.name, permissions: role.permissions, grants: role.grants },
    });

    res.status(201).json({ success: true, message: 'Role created', data: { ...role, memberCount: 0 } });
  },
];

router.post('/', createRole);
router.post('/create', createRole);

const updateRoleFields = [
  validate({ body: roleFields.partial() }),
  async (req, res) => {
    const role = await findRole(req);
    const fields = await readFields(req, { roleId: role.id });

    const updated = await updateRole(role.id, fields);

    const before = role.permissions || [];
    const after = updated.permissions || [];
    await logAdminAction(req.user, 'role.update', {
      details: {
        name: updated.name,
        ...(role.name !== updated.name ? { renamed_from: role.name } : {}),
        added: after.filter((key) => !before.includes(key)),
        removed: before.filter((key) => !after.includes(key)),
        ...((role.grants || []).join() !== (updated.grants || []).join()
          ? { grants: { from: role.grants, to: updated.grants } }
          : {}),
      },
    });
    await cancelLostInvites(req.user);

    res.status(200).json({ success: true, message: 'Role saved', data: updated });
  },
];

router.patch('/:roleId', updateRoleFields);
router.post('/:roleId/update', updateRoleFields);

const removeRole = async (req, res) => {
  const role = await findRole(req);

  const member = await findAnyRoleMember(role.id);
  if (member) {
    throw new BadRequest('Remove everyone from this role before deleting it');
  }

  await deleteRole(role.id);
  await logAdminAction(req.user, 'role.delete', { details: { name: role.name, permissions: role.permissions } });

  res.status(200).json({ success: true, message: 'Role deleted' });
};

router.delete('/:roleId', removeRole);
router.post('/:roleId/delete', removeRole);

const sendMembers = async (req, res) => {
  const role = await findRole(req);

  res.status(200).json({ success: true, data: await listRoleMembers(role.id) });
};

router.get('/:roleId/members', sendMembers);
router.post('/:roleId/members', (req, res, next) => (req.body.userId === undefined ? sendMembers(req, res) : next()));

const memberChange = validate({ body: z.object({ userId: integerId('User not found') }) });

const memberFromPath = (req, res, next) => {
  req.body = { userId: req.params.userId };
  next();
};

const changeMember = (adding) => async (req, res) => {
  const role = await findRole(req);

  const target = await findUserById(req.body.userId);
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
    details: adding ? { added: [role.name], removed: [] } : { added: [], removed: [role.name] },
  });
  if (!adding) await cancelLostInvites(req.user);

  res.status(200).json({ success: true, message: adding ? `${target.username} added` : `${target.username} removed` });
};

router.post('/:roleId/members', memberChange, changeMember(true));
router.post('/:roleId/members/add', memberChange, changeMember(true));
router.delete('/:roleId/members/:userId', memberFromPath, changeMember(false));
router.post('/:roleId/members/remove', memberChange, changeMember(false));

export default router;
