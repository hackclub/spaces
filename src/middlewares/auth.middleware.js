import { getUser } from '../utils/user.js';
import { Unauthorized } from '../lib/errors.js';

export const getRequestToken = (req) => req.headers?.authorization || req.cookies?.auth_token || null;

export const getRequestUser = async (req) => {
  const token = getRequestToken(req);
  return token ? getUser(token) : null;
};

export const authenticate = async (req) => {
  const token = getRequestToken(req);
  if (!token) {
    throw new Unauthorized('Authorization token required');
  }

  const user = await getUser(token);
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
