import { resolveAccess } from '../roles/permissions.service.js';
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

export const requirePermission = (permission) => requireRole((user, permissions) => permissions.has(permission), "You don't have permission to do that");

export const requireAnyPermission = (...list) => requireRole((user, permissions) => list.some((permission) => permissions.has(permission)), "You don't have permission to do that");

export const requireRoleGranting = requireRole((user, permissions, grants) => user.is_superadmin || grants.length > 0, "You don't have permission to do that");

export const requireSuperadmin = requireRole((user) => user.is_superadmin, 'Superadmin access required');
