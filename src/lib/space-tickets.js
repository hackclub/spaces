import crypto from 'crypto';
import { ENTER_PATH, signSpaceTicket } from '../../space-apps/shared/space-login.mjs';

export const TICKET_TTL_MS = 60 * 1000;

export const newSpaceSecret = () => crypto.randomBytes(24).toString('hex');

export const createSpaceTicket = (secret, ttlMs = TICKET_TTL_MS) => signSpaceTicket(secret, ttlMs);

export const spaceEnterUrl = (accessUrl, secret) => {
  const url = new URL(accessUrl);
  url.username = '';
  url.password = '';
  url.pathname = ENTER_PATH;
  url.search = new URLSearchParams({ ticket: createSpaceTicket(secret) }).toString();
  url.hash = '';
  return url.toString();
};
