import crypto from 'crypto';

export const ENTER_PATH = '/__spaces/enter';
export const END_PATH = '/__spaces/end';
const TICKET_CONTEXT = 'spaces-ticket';
const END_CONTEXT = 'spaces-end';
const VISITOR = /^[a-f0-9]{1,64}$/;
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const FAILED_TICKET_LIMIT = 20;
const FAILED_TICKET_WINDOW_MS = 15 * 60 * 1000;

const digest = (value) => crypto.createHash('sha256').update(value).digest();

export const matches = (given, expected) => crypto.timingSafeEqual(digest(String(given)), digest(expected));

const ticketSignature = (secret, payload, context) =>
  crypto.createHmac('sha256', secret).update(`${context}.${payload}`).digest('base64url');

export const createTicketReader = (secret, context = TICKET_CONTEXT) => {
  const usedTickets = new Map();

  return (ticket) => {
    if (!secret || typeof ticket !== 'string') return null;
    const [payload, signature, extra] = ticket.split('.');
    if (!payload || !signature || extra !== undefined) return null;
    if (!matches(signature, ticketSignature(secret, payload, context))) return null;
    let data;
    try {
      data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    const now = Date.now();
    for (const [nonce, expires] of usedTickets) {
      if (expires < now) usedTickets.delete(nonce);
    }
    if (typeof data?.e !== 'number' || data.e < now || typeof data.n !== 'string' || usedTickets.has(data.n))
      return null;
    usedTickets.set(data.n, data.e);
    return data;
  };
};

export const clientIp = (req) =>
  String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim() ||
  req.socket.remoteAddress ||
  '';

export const cookieValue = (req, name) => {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return '';
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const notSignedInPage = ({ title, message, dashboardUrl }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="color-scheme" content="dark light">
<link rel="icon" href="data:,">
<style>
  :root { --bg: #fff; --text: #1f2d3d; --muted: #5c6b7a; --accent: #ec3750; }
  @media (prefers-color-scheme: dark) { :root { --bg: #17171d; --text: #f2f4f7; --muted: #a3acb8; } }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { width: min(380px, 100% - 32px); }
  h1 { margin: 0 0 8px; font-size: 24px; }
  p { margin: 0 0 20px; color: var(--muted); }
  a { display: inline-block; padding: 10px 18px; border-radius: 6px; background: var(--accent); color: #fff; font-weight: 600; text-decoration: none; }
</style>
</head>
<body>
<main>
  <h1>Open this space from Spaces</h1>
  <p>${escapeHtml(message)}</p>
  <a href="${escapeHtml(dashboardUrl)}">Go to your dashboard</a>
</main>
</body>
</html>`;

const createFailureLimiter = () => {
  const failures = new Map();

  return {
    blocked(ip) {
      const entry = failures.get(ip);
      if (!entry) return false;
      if (Date.now() - entry.since > FAILED_TICKET_WINDOW_MS) {
        failures.delete(ip);
        return false;
      }
      return entry.count >= FAILED_TICKET_LIMIT;
    },
    record(ip) {
      const entry = failures.get(ip);
      if (!entry || Date.now() - entry.since > FAILED_TICKET_WINDOW_MS)
        failures.set(ip, { count: 1, since: Date.now() });
      else entry.count += 1;
    },
    clear(ip) {
      failures.delete(ip);
    },
  };
};

export const createSpaceLogin = ({ secret, cookieName, sessionLabel, pageTitle, dashboardUrl }) => {
  const readTicket = createTicketReader(secret);
  const readEndTicket = createTicketReader(secret, END_CONTEXT);
  const failures = createFailureLimiter();
  const ended = new Set();
  const openSockets = new Map();

  const sessionToken = (visitor) =>
    crypto.createHmac('sha256', secret).update(`${sessionLabel}.${visitor}`).digest('hex');

  const sessionCookie = (req, visitor) => {
    const secure =
      String(req.headers['x-forwarded-proto'] || '')
        .split(',')[0]
        .trim() === 'https'
        ? '; Secure'
        : '';
    return `${cookieName}=${visitor}.${sessionToken(visitor)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
  };

  const sendPage = (res, status, message, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    return res.end(notSignedInPage({ title: pageTitle, message, dashboardUrl }));
  };

  const visitorOf = (req) => {
    const [visitor, token, extra] = cookieValue(req, cookieName).split('.');
    if (!secret || !token || extra !== undefined || ended.has(visitor)) return null;
    return matches(token, sessionToken(visitor)) ? visitor : null;
  };

  const loggedIn = (req) => visitorOf(req) !== null;

  const closeOnSignOut = (req, socket) => {
    const visitor = visitorOf(req);
    if (!openSockets.has(visitor)) openSockets.set(visitor, new Set());
    const sockets = openSockets.get(visitor);
    sockets.add(socket);
    socket.on('close', () => {
      sockets.delete(socket);
      if (!sockets.size && openSockets.get(visitor) === sockets) openSockets.delete(visitor);
    });
  };

  const handleEnd = (req, res, url) => {
    const data = req.method === 'POST' ? readEndTicket(url.searchParams.get('ticket')) : null;
    if (!Array.isArray(data?.s)) {
      res.writeHead(403, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      return res.end('Not allowed');
    }
    for (const visitor of data.s) {
      ended.add(visitor);
      for (const socket of openSockets.get(visitor) ?? []) socket.destroy();
    }
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    return res.end();
  };

  const handleEnter = (req, res, url) => {
    const ip = clientIp(req);
    if (failures.blocked(ip)) {
      return sendPage(
        res,
        429,
        'Too many tries. Wait a few minutes, then open your space from your Spaces dashboard.',
        { 'Retry-After': '900' },
      );
    }
    const data = readTicket(url.searchParams.get('ticket'));
    const visitor = VISITOR.test(data?.s) ? data.s : crypto.randomBytes(16).toString('hex');
    if (data && !ended.has(visitor)) {
      failures.clear(ip);
      res.writeHead(302, {
        'Set-Cookie': sessionCookie(req, visitor),
        Location: '/',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      });
      return res.end();
    }
    failures.record(ip);
    return sendPage(
      res,
      403,
      'That link has expired or was already used. Open your space again from your Spaces dashboard.',
    );
  };

  const withoutSessionCookie = (header) =>
    String(header || '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part && !part.startsWith(`${cookieName}=`))
      .join('; ');

  return { loggedIn, handleEnter, handleEnd, closeOnSignOut, sendPage, withoutSessionCookie };
};
