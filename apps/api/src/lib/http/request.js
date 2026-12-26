import { readSessionCookie } from './cookies.js';

export const getRequestToken = (req) => req.headers?.authorization || readSessionCookie(req);
