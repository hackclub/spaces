import pg from '../../lib/db.js';

export const PERMISSIONS = [
  { key: 'stats.view', category: 'Insights', label: 'See stats and growth charts' },
  { key: 'usage.view', category: 'Insights', label: 'See how much each person uses spaces, and unusual runs' },
  { key: 'hackatime.view', category: 'Insights', label: 'See Hackatime time tracked in spaces' },
  { key: 'users.view', category: 'User data', label: 'See the users list, including emails' },
  { key: 'spaces.view', category: 'User data', label: 'See the spaces list, including lock reasons' },
  { key: 'users.limits', category: 'User management', label: 'Change how many spaces someone can have and run' },
  { key: 'users.sign_out', category: 'User management', label: 'Sign someone out on every device' },
  { key: 'users.stop_spaces', category: 'User management', label: "Stop someone's running spaces" },
  { key: 'users.suspend', category: 'User management', label: 'Suspend accounts and let them back in' },
  { key: 'spaces.delete', category: 'User management', label: 'Delete spaces' },
  { key: 'users.delete', category: 'User management', label: 'Delete accounts and all their spaces' },
  { key: 'beta.manage', category: 'Access', label: 'Give or remove beta access' },
  { key: 'events.manage', category: 'Access', label: 'Manage events and the people who signed in with their codes' },
  {
    key: 'spaces.skip_verification',
    category: 'Access',
    label: 'Create spaces without HCA verification',
    perk: true,
  },
  { key: 'moderation.lock', category: 'Moderation', label: 'Lock and unlock spaces' },
  { key: 'moderation.files', category: 'Moderation', label: "Browse and download a space's files" },
  { key: 'moderation.full_access', category: 'Moderation', label: 'Open any space' },
  { key: 'logs.view', category: 'Audit', label: 'Read the admin log' },
  { key: 'sandbox.view', category: 'Dev', label: 'See sandbox and snapshot stats' },
  { key: 'templates.manage', category: 'Dev', label: 'See and rebuild space templates' },
];

export const PERMISSION_KEYS = new Set(PERMISSIONS.map((permission) => permission.key));
export const STAFF_PERMISSION_KEYS = PERMISSIONS.filter((permission) => !permission.perk).map(
  (permission) => permission.key,
);
export const isStaffPermissionList = (permissions) =>
  (permissions || []).some((key) => STAFF_PERMISSION_KEYS.includes(key));

export const cleanPermissions = (permissions) =>
  [...new Set((Array.isArray(permissions) ? permissions : []).filter((key) => PERMISSION_KEYS.has(key)))].sort(
    (a, b) => PERMISSIONS.findIndex((p) => p.key === a) - PERMISSIONS.findIndex((p) => p.key === b),
  );

export const getUserRoles = (userId) =>
  pg('user_roles')
    .join('roles', 'roles.id', 'user_roles.role_id')
    .where('user_roles.user_id', userId)
    .select('roles.id', 'roles.name', 'roles.permissions', 'roles.grants')
    .orderBy('roles.name');

export const isStaffRole = (role) => isStaffPermissionList(role?.permissions) || (role?.grants || []).length > 0;

const grantsFrom = (roles) => [...new Set(roles.flatMap((role) => role.grants || []))];

const permissionsFrom = (roles) =>
  new Set(roles.flatMap((role) => role.permissions || []).filter((key) => PERMISSION_KEYS.has(key)));

export const getPermissions = async (user, ownRoles = null) => {
  if (!user) return new Set();
  if (user.is_superadmin) return new Set(PERMISSION_KEYS);
  return permissionsFrom(ownRoles ?? (await getUserRoles(user.id)));
};

export const VIEW_AS_COOKIE = 'view_as';

export const resolveAccess = async (user, req, { ownRoles = null } = {}) => {
  const roleIds = user?.is_superadmin
    ? String(req.cookies?.[VIEW_AS_COOKIE] ?? '')
        .split(',')
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0)
    : [];
  const roles = roleIds.length
    ? await pg('roles').whereIn('id', roleIds).select('id', 'name', 'permissions', 'grants').orderBy('name')
    : [];

  if (!roles.length) {
    const own = user && !user.is_superadmin ? (ownRoles ?? (await getUserRoles(user.id))) : [];
    return { user, permissions: await getPermissions(user, own), grants: grantsFrom(own), viewingAs: null };
  }

  return {
    user: { ...user, is_superadmin: false },
    permissions: permissionsFrom(roles),
    grants: grantsFrom(roles),
    viewingAs: roles.map(({ id, name }) => ({ id, name })),
  };
};

export const hasPermission = async (user, permission, ownRoles = null) =>
  (await getPermissions(user, ownRoles)).has(permission);

export const isStaff = async (user) => Boolean(user.is_superadmin) || (await getUserRoles(user.id)).some(isStaffRole);

export const canManageUser = async (actor, target) =>
  !target || Boolean(actor.is_superadmin) || !(await isStaff(target));

export const grantableRoles = async (grants) =>
  grants.length
    ? (
        await pg('roles')
          .whereIn('id', grants)
          .select('id', 'name', 'description', 'permissions', 'grants')
          .orderBy('name')
      )
        .filter((role) => !isStaffRole(role))
        .map(({ id, name, description }) => ({ id, name, description }))
    : [];

export const STAFF_ONLY_MESSAGE = 'Only superadmins can manage people with roles';
