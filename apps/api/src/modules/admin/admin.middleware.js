import { resolveAccess, STAFF_PERMISSION_KEYS } from '../roles/permissions.service.js';
import { Forbidden } from '../../lib/errors.js';
import { authenticate } from '../auth/auth.middleware.js';

const requireRole = (allowed, message) => async (req, res, next) => {
  const access = await resolveAccess(await authenticate(req), req);

  if (!allowed(access.user, access.permissions, access.grants)) {
    throw new Forbidden(message);
  }

  req.user = access.user;
  req.permissions = access.permissions;
  req.grants = access.grants;
  next();
};

export const requirePermission = (permission) =>
  requireRole((user, permissions) => permissions.has(permission), "You don't have permission to do that");

export const requirePermissions = (...keys) =>
  requireRole((user, permissions) => keys.every((key) => permissions.has(key)), "You don't have permission to do that");

export const requireRoleGranting = requireRole(
  (user, permissions, grants) => user.is_superadmin || grants.length > 0,
  "You don't have permission to do that",
);

export const requireSuperadmin = requireRole((user) => user.is_superadmin, 'Superadmin access required');

export const requireStaff = requireRole(
  (user, permissions) => user.is_superadmin || STAFF_PERMISSION_KEYS.some((key) => permissions.has(key)),
  'Only people with an admin role can do that',
);
