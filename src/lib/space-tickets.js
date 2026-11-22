import crypto from 'crypto';

export const SPACE_ENTER_PATH = '/__spaces/enter';
export const TICKET_TTL_MS = 60 * 1000;

export const newSpaceSecret = () => crypto.randomBytes(24).toString('hex');

export const createSpaceTicket = (secret, ttlMs = TICKET_TTL_MS) => {
  const payload = Buffer.from(JSON.stringify({
    e: Date.now() + ttlMs,
    n: crypto.randomBytes(16).toString('hex')
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(`spaces-ticket.${payload}`).digest('base64url');
  return `${payload}.${signature}`;
};

export const spaceEnterUrl = (accessUrl, secret) => {
  const url = new URL(accessUrl);
  url.username = '';
  url.password = '';
  url.pathname = SPACE_ENTER_PATH;
  url.search = new URLSearchParams({ ticket: createSpaceTicket(secret) }).toString();
  url.hash = '';
  return url.toString();
};
