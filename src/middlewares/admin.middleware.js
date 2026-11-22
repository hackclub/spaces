import { getUser } from '../utils/user.js';
import { resolveAccess } from '../utils/permissions.js';
import { Forbidden, Unauthorized } from '../lib/errors.js';

const requireRole = (allowed, message) => async (req, res, next) => {
  const authorization = req.headers.authorization || req.cookies?.auth_token || req.body?.authorization;

  if (!authorization) {
    throw new Unauthorized('Authorization token required');
  }

  const user = await getUser(authorization);

  if (!user) {
    throw new Unauthorized('Invalid authorization token');
  }

  const access = await resolveAccess(user, req);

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
