import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { postgresStore } from './rate-limit-store.js';
import { TooManyRequests } from '../errors.js';

export const SEND_CODE_WINDOW_MS = 60 * 60 * 1000;
export const SEND_CODE_PER_IP = 20;
export const SEND_CODE_GLOBAL = 300;
export const SEND_CODE_EVENTS = 240;
export const ACCOUNT_WINDOW_MS = 15 * 60 * 1000;
export const ACCOUNT_FAILURES_PER_IP = 30;
export const AUTH_ATTEMPTS_PER_EMAIL = 5;
export const OAUTH_LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const OAUTH_LOGIN_PER_IP = 100;

export const ipKey = (req) => `ip:${ipKeyGenerator(req.ip)}`;

export const requesterKey = (req) => (req.user?.id ? `user:${req.user.id}` : ipKey(req));

const typedKey = (field) => (req) => `email:${req.body[field].trim().toLowerCase()}:${ipKey(req)}`;

/**
 * @param {{ name: string, windowMs: number, max: number | ((req: any) => number | Promise<number>), message?: string, key?: (req: any) => string, handler?: (req: any, res: any, next: any) => void } & Record<string, any>} options
 */
export const limiter = ({ name, windowMs, max, message, key = ipKey, handler, ...options }) =>
  rateLimit({
    windowMs,
    limit: max,
    keyGenerator: key,
    store: postgresStore(`${name}:`),
    passOnStoreError: true,
    standardHeaders: true,
    legacyHeaders: false,
    handler: handler ?? ((req, res, next) => next(new TooManyRequests(message))),
    ...options,
  });

export const apiLimiter = limiter({
  name: 'api-ip',
  windowMs: 60 * 1000,
  max: 300,
  message: 'Too many requests. Please slow down and try again shortly.',
});

export const SEND_CODE_IP = {
  name: 'send-code-ip',
  windowMs: SEND_CODE_WINDOW_MS,
  max: SEND_CODE_PER_IP,
  skipFailedRequests: true,
  message:
    'Too many verification codes were requested from your network. Please try again in an hour, or continue with HCA.',
};

export const SEND_CODE_TOTAL = {
  name: 'send-code-global',
  windowMs: SEND_CODE_WINDOW_MS,
  max: SEND_CODE_GLOBAL,
  key: () => 'global',
  skipFailedRequests: true,
  standardHeaders: false,
  message:
    "We're sending a lot of verification codes right now. Please try again in a little while, or continue with HCA.",
};

export const sendCodeGlobalLimiter = limiter(SEND_CODE_TOTAL);

/** @param {'email' | 'identifier'} field */
export const authLimiter = (field) =>
  limiter({
    name: 'auth-email',
    windowMs: ACCOUNT_WINDOW_MS,
    max: AUTH_ATTEMPTS_PER_EMAIL,
    key: typedKey(field),
    message: 'Too many authentication attempts. Please try again in 15 minutes.',
  });

export const ACCOUNT_IP = {
  name: 'account-ip',
  windowMs: ACCOUNT_WINDOW_MS,
  max: ACCOUNT_FAILURES_PER_IP,
  skipSuccessfulRequests: true,
  message: 'Too many failed attempts from your network. Please try again in 15 minutes.',
};

export const accountIpLimiter = limiter(ACCOUNT_IP);

export const usernameCheckLimiter = limiter({
  name: 'username-check',
  windowMs: 10 * 60 * 1000,
  max: 60,
  key: requesterKey,
  message: 'Too many username checks. Please wait a few minutes and try again.',
});

const OAUTH_LOGIN_NAME = 'oauth-login-ip';
const oauthLogins = postgresStore(`${OAUTH_LOGIN_NAME}:`);

export const forgetOauthLogin = (req) => oauthLogins.decrement(ipKey(req));

export const oauthLoginLimiter = limiter({
  name: OAUTH_LOGIN_NAME,
  windowMs: OAUTH_LOGIN_WINDOW_MS,
  max: OAUTH_LOGIN_PER_IP,
  handler: (req, res) => {
    res.redirect('/?error=oauth_rate_limited');
  },
});

export const spaceOpsLimiter = limiter({
  name: 'space-ops',
  windowMs: 60 * 1000,
  max: 20,
  key: requesterKey,
  message: 'Too many space actions. Please try again in 1 minute.',
});

export const clubsLimiter = limiter({
  name: 'clubs',
  windowMs: 10 * 60 * 1000,
  max: 60,
  key: requesterKey,
  message: 'Too many club API requests. Please try again in 10 minutes.',
});
