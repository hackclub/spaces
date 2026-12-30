import { Unauthorized } from '../../lib/errors.js';
import { getRequestToken } from '../../lib/http/request.js';
import { findSessionUser } from '../sessions/sessions.service.js';

export { getRequestToken };

export const getRequestUser = async (req) => {
  if (req.mcpUser) return req.mcpUser;
  const token = getRequestToken(req);
  return token ? findSessionUser(token) : null;
};

export const authenticate = async (req) => {
  if (req.mcpUser) {
    req.user = req.mcpUser;
    return req.mcpUser;
  }

  const token = getRequestToken(req);
  if (!token) {
    throw new Unauthorized('Authorization token required');
  }

  const user = req.sessionUser === undefined ? await findSessionUser(token) : req.sessionUser;
  if (!user) {
    throw new Unauthorized('Invalid authorization token');
  }

  req.user = user;
  req.authToken = token;
  return user;
};

export const requireAuth = async (req, res, next) => {
  await authenticate(req);
  next();
};
