import crypto from 'crypto';

export const ENTER_PATH = '/__spaces/enter';
const TICKET_CONTEXT = 'spaces-ticket';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const FAILED_TICKET_LIMIT = 20;
const FAILED_TICKET_WINDOW_MS = 15 * 60 * 1000;

const digest = (value) => crypto.createHash('sha256').update(value).digest();

export const matches = (given, expected) => crypto.timingSafeEqual(digest(String(given)), digest(expected));

const ticketSignature = (secret, payload) =>
  crypto.createHmac('sha256', secret).update(`${TICKET_CONTEXT}.${payload}`).digest('base64url');

export const signSpaceTicket = (secret, ttlMs) => {
  const payload = Buffer.from(
    JSON.stringify({
      e: Date.now() + ttlMs,
      n: crypto.randomBytes(16).toString('hex'),
    }),
  ).toString('base64url');
  return `${payload}.${ticketSignature(secret, payload)}`;
};

export const createTicketVerifier = (secret) => {
  const usedTickets = new Map();

  return (ticket) => {
    if (!secret || typeof ticket !== 'string') return false;
    const [payload, signature, extra] = ticket.split('.');
    if (!payload || !signature || extra !== undefined) return false;
    if (!matches(signature, ticketSignature(secret, payload))) return false;
    let data;
    try {
      data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return false;
    }
    const now = Date.now();
    for (const [nonce, expires] of usedTickets) {
      if (expires < now) usedTickets.delete(nonce);
    }
    if (typeof data?.e !== 'number' || data.e < now || typeof data.n !== 'string' || usedTickets.has(data.n))
      return false;
    usedTickets.set(data.n, data.e);
    return true;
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
  const sessionToken = crypto.createHmac('sha256', secret).update(sessionLabel).digest('hex');
  const ticketIsValid = createTicketVerifier(secret);
  const failures = createFailureLimiter();

  const sessionCookie = (req) => {
    const secure =
      String(req.headers['x-forwarded-proto'] || '')
        .split(',')[0]
        .trim() === 'https'
        ? '; Secure'
        : '';
    return `${cookieName}=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
  };

  const sendPage = (res, status, message, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    return res.end(notSignedInPage({ title: pageTitle, message, dashboardUrl }));
  };

  const loggedIn = (req) => Boolean(secret) && matches(cookieValue(req, cookieName), sessionToken);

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
    if (ticketIsValid(url.searchParams.get('ticket'))) {
      failures.clear(ip);
      res.writeHead(302, {
        'Set-Cookie': sessionCookie(req),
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

  return { loggedIn, handleEnter, sendPage, withoutSessionCookie };
};
