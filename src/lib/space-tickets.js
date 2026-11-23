import crypto from 'crypto';
import { ENTER_PATH, signSpaceTicket } from '../../space-apps/shared/space-login.mjs';
import { config } from './config.js';
import { createTokenCrypto } from './crypto.js';

export const TICKET_TTL_MS = 60 * 1000;

export const newSpaceSecret = () => crypto.randomBytes(24).toString('hex');

const storedSecrets = createTokenCrypto(() => config.spacesTicketKey);

export const sealSpaceSecret = (secret) => (storedSecrets.configured() ? storedSecrets.encrypt(secret) : secret);

export const openSpaceSecret = (stored) => (typeof stored === 'string' && stored.startsWith('v1.') ? storedSecrets.decrypt(stored) : stored);

export const createSpaceTicket = (secret, ttlMs = TICKET_TTL_MS) => signSpaceTicket(secret, ttlMs);

export const spaceEnterUrl = (accessUrl, storedSecret) => {
  const url = new URL(accessUrl);
  url.username = '';
  url.password = '';
  url.pathname = ENTER_PATH;
  url.search = new URLSearchParams({ ticket: createSpaceTicket(openSpaceSecret(storedSecret)) }).toString();
  url.hash = '';
  return url.toString();
};
