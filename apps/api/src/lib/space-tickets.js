import crypto from 'crypto';
import { config } from './config.js';
import { createTokenCrypto } from './crypto.js';

export const ENTER_PATH = '/__spaces/enter';
export const END_PATH = '/__spaces/end';
const TICKET_CONTEXT = 'spaces-ticket';
const END_CONTEXT = 'spaces-end';
const TICKET_TTL_MS = 60 * 1000;

const signSpaceTicket = (secret, context, ttlMs, subject) => {
  const payload = Buffer.from(
    JSON.stringify({
      e: Date.now() + ttlMs,
      n: crypto.randomBytes(16).toString('hex'),
      ...(subject ? { s: subject } : {}),
    }),
  ).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(`${context}.${payload}`).digest('base64url');
  return `${payload}.${signature}`;
};

export const newSpaceSecret = () => crypto.randomBytes(24).toString('hex');

const storedSecrets = createTokenCrypto(() => config.spacesTicketKey);

export const sealSpaceSecret = (secret) => (storedSecrets.configured() ? storedSecrets.encrypt(secret) : secret);

export const openSpaceSecret = (stored) =>
  typeof stored === 'string' && stored.startsWith('v1.') ? storedSecrets.decrypt(stored) : stored;

export const createSpaceTicket = (secret, { ttlMs = TICKET_TTL_MS, visitor = null } = {}) =>
  signSpaceTicket(secret, TICKET_CONTEXT, ttlMs, visitor);

export const spaceVisitor = (sessionHash) =>
  crypto.createHash('sha256').update(`spaces-visitor.${sessionHash}`).digest('hex').slice(0, 32);

const ticketUrl = (accessUrl, pathname, ticket) => {
  const url = new URL(accessUrl);
  url.username = '';
  url.password = '';
  url.pathname = pathname;
  url.search = new URLSearchParams({ ticket }).toString();
  url.hash = '';
  return url.toString();
};

/** @param {string} accessUrl @param {string} storedSecret @param {string | null} [visitor] */
export const spaceEnterUrl = (accessUrl, storedSecret, visitor = null) =>
  ticketUrl(accessUrl, ENTER_PATH, createSpaceTicket(openSpaceSecret(storedSecret), { visitor }));

/** @param {string} accessUrl @param {string} storedSecret @param {string[]} visitors */
export const spaceEndUrl = (accessUrl, storedSecret, visitors) =>
  ticketUrl(accessUrl, END_PATH, signSpaceTicket(openSpaceSecret(storedSecret), END_CONTEXT, TICKET_TTL_MS, visitors));
