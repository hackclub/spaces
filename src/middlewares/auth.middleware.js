import { getUser } from '../utils/user.js';
import { Unauthorized } from '../lib/errors.js';

export const extractAuth = (req, res, next) => {
  req.authToken = req.headers.authorization || req.cookies?.auth_token || null;
  next();
};

export const requireAuth = async (req, res, next) => {
  const authorization = req.headers.authorization || req.cookies?.auth_token;

  if (!authorization) {
    throw new Unauthorized('Authorization required');
  }

  const user = await getUser(authorization);
  if (!user) {
    throw new Unauthorized('Invalid authorization token');
  }

  req.user = user;
  req.authToken = authorization;
  next();
};
