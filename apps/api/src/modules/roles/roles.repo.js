import pg from '../../lib/db.js';

const ROLE_FIELDS = ['id', 'name', 'description', 'permissions', 'grants'];

export const listRolesWithMemberCounts = () =>
  pg('roles')
    .leftJoin('user_roles', 'user_roles.role_id', 'roles.id')
    .select(
      'roles.id',
      'roles.name',
      'roles.description',
      'roles.permissions',
      'roles.grants',
      pg.raw('count(user_roles.user_id)::int as "memberCount"'),
    )
    .groupBy('roles.id')
    .orderBy('roles.name');

export const listRoles = () =>
  pg('roles')
    .select(...ROLE_FIELDS)
    .orderBy('name');

export const findRoleById = (roleId) => pg('roles').where('id', roleId).first();

export const findOtherRoleByName = (name, roleId) =>
  pg('roles')
    .whereRaw('lower(name) = ?', [name.toLowerCase()])
    .whereNot('id', roleId ?? 0)
    .first();

export const findRolesByIds = (roleIds, columns) =>
  pg('roles')
    .whereIn('id', roleIds)
    .select(...columns);

export const findRoleAccess = (roleId) => pg('roles').where('id', roleId).select('permissions', 'grants').first();

export const findRoleGivingRole = (roleId) => pg('roles').whereRaw('? = any(grants)', [roleId]).select('name').first();

export const insertRole = async (fields) => {
  const [role] = await pg('roles').insert(fields).returning(ROLE_FIELDS);
  return role;
};

export const updateRole = async (roleId, fields) => {
  const [updated] = await pg('roles')
    .where('id', roleId)
    .update({ ...fields, updated_at: pg.fn.now() })
    .returning(ROLE_FIELDS);
  return updated;
};

export const deleteRole = (roleId) =>
  pg.transaction(async (trx) => {
    await trx('roles').where('id', roleId).delete();
    await trx('roles')
      .whereRaw('? = any(grants)', [roleId])
      .update({ grants: pg.raw('array_remove(grants, ?)', [roleId]) });
  });

export const findAnyRoleMember = (roleId) => pg('user_roles').where('role_id', roleId).first();

export const listRoleMembers = (roleId) =>
  pg('user_roles')
    .join('users', 'users.id', 'user_roles.user_id')
    .where('user_roles.role_id', roleId)
    .select('users.id', 'users.username', 'users.email', 'users.is_superadmin', 'user_roles.created_at as added_at')
    .orderBy('users.username');

export const findUserRole = (userId, roleId) => pg('user_roles').where({ user_id: userId, role_id: roleId }).first();

export const addUserRole = (userId, roleId) => pg('user_roles').insert({ user_id: userId, role_id: roleId });

export const addUserRoleIfMissing = (userId, roleId) =>
  pg('user_roles').insert({ user_id: userId, role_id: roleId }).onConflict(['user_id', 'role_id']).ignore();

export const removeUserRole = (userId, roleId) => pg('user_roles').where({ user_id: userId, role_id: roleId }).delete();

export const replaceUserRoles = (userId, { removedIds, addedIds }) =>
  pg.transaction(async (trx) => {
    if (removedIds.length) {
      await trx('user_roles').where('user_id', userId).whereIn('role_id', removedIds).delete();
    }
    if (addedIds.length) {
      await trx('user_roles').insert(addedIds.map((roleId) => ({ user_id: userId, role_id: roleId })));
    }
  });

export const listInvites = (roleIds) =>
  pg('role_invites')
    .join('roles', 'roles.id', 'role_invites.role_id')
    .leftJoin('users', 'users.id', 'role_invites.granted_by')
    .whereIn('role_invites.role_id', roleIds)
    .select(
      'role_invites.id',
      'role_invites.email',
      'role_invites.created_at',
      'roles.id as role_id',
      'roles.name as role_name',
      'users.username as granted_by',
    )
    .orderBy('role_invites.created_at', 'desc');

export const findInvite = (email, roleId) => pg('role_invites').where({ email, role_id: roleId }).first();

export const insertInvite = (invite) => pg('role_invites').insert(invite);

export const deleteInvite = (inviteId) => pg('role_invites').where('id', inviteId).delete();

export const deleteInvites = (inviteIds, db = pg) => db('role_invites').whereIn('id', inviteIds).delete();

export const listInvitesWithGranters = (where, db = pg) =>
  db('role_invites')
    .join('roles', 'roles.id', 'role_invites.role_id')
    .leftJoin('users', 'users.id', 'role_invites.granted_by')
    .where(where)
    .select(
      'role_invites.id',
      'role_invites.email',
      'role_invites.role_id',
      'role_invites.granted_by',
      'roles.name as role_name',
      'roles.permissions',
      'roles.grants',
      'users.email as granter_email',
      'users.is_superadmin as granter_is_superadmin',
      pg.raw(`exists (
        select 1 from user_roles
        join roles as held on held.id = user_roles.role_id
        where user_roles.user_id = role_invites.granted_by and role_invites.role_id = any(held.grants)
      ) as granter_has_grant`),
    );
