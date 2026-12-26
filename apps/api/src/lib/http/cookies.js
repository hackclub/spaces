import { config } from '../config.js';

const OLD_SESSION_COOKIE = 'auth_token';
const OLD_SESSION_COOKIE_UNTIL = Date.parse('2027-01-12T00:00:00Z');

export const siteCookieName = (name) => (config.isProduction ? `__Host-${name}` : name);

/** @type {{ httpOnly: true, secure: true, path: '/' }} */
export const SITE_COOKIE = { httpOnly: true, secure: true, path: '/' };

const sessionCookieName = () => siteCookieName('auth_token');

const clearOldSessionCookie = (res) => {
  if (sessionCookieName() !== OLD_SESSION_COOKIE) res.clearCookie(OLD_SESSION_COOKIE, SITE_COOKIE);
};

export const readSessionCookie = (req) =>
  req.cookies?.[sessionCookieName()] ||
  (Date.now() < OLD_SESSION_COOKIE_UNTIL && req.cookies?.[OLD_SESSION_COOKIE]) ||
  null;

export const writeSessionCookie = (res, token, { maxAge, sameSite }) => {
  clearOldSessionCookie(res);
  res.cookie(sessionCookieName(), token, { ...SITE_COOKIE, maxAge, sameSite });
};

export const clearSessionCookie = (res) => {
  clearOldSessionCookie(res);
  res.clearCookie(sessionCookieName(), SITE_COOKIE);
};
