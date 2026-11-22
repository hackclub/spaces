import http from "http";
import net from "net";
import crypto from "crypto";

const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const TARGET_PORT = Number.parseInt(process.env.TARGET_PORT, 10) || 3001;
const TARGET_HOST = "127.0.0.1";
const SECRET = process.env.SPACE_PASSWORD || "";
const USERNAME = process.env.DESKTOP_USERNAME || "abc";
const UPSTREAM_BASIC_AUTH = process.env.UPSTREAM_BASIC_AUTH !== "0";
const DASHBOARD_URL = process.env.DASHBOARD_URL || "https://spaces.hackclub.com";
const ENTER_PATH = "/__spaces/enter";
const SESSION_COOKIE = "spaces_desktop_session";
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const FAILED_TICKET_LIMIT = 20;
const FAILED_TICKET_WINDOW_MS = 15 * 60 * 1000;

const digest = (value) => crypto.createHash("sha256").update(value).digest();
const matches = (given, expected) => crypto.timingSafeEqual(digest(String(given)), digest(expected));
const sessionToken = crypto.createHmac("sha256", SECRET).update("desktop-session").digest("hex");
const upstreamAuth = `Basic ${Buffer.from(`${USERNAME}:${SECRET}`).toString("base64")}`;
const failedTickets = new Map();
const usedTickets = new Map();

const clientIp = (req) => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "";

const cookieValue = (req, name) => {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
};

const withoutSessionCookie = (header) => String(header || "")
  .split(";")
  .map((part) => part.trim())
  .filter((part) => part && !part.startsWith(`${SESSION_COOKIE}=`))
  .join("; ");

const loggedIn = (req) => Boolean(SECRET) && matches(cookieValue(req, SESSION_COOKIE), sessionToken);

const ticketIsValid = (ticket) => {
  if (!SECRET || typeof ticket !== "string") return false;
  const [payload, signature, extra] = ticket.split(".");
  if (!payload || !signature || extra !== undefined) return false;
  const expected = crypto.createHmac("sha256", SECRET).update(`spaces-ticket.${payload}`).digest("base64url");
  if (!matches(signature, expected)) return false;
  let data;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return false;
  }
  const now = Date.now();
  for (const [nonce, expires] of usedTickets) {
    if (expires < now) usedTickets.delete(nonce);
  }
  if (typeof data?.e !== "number" || data.e < now || typeof data.n !== "string" || usedTickets.has(data.n)) return false;
  usedTickets.set(data.n, data.e);
  return true;
};

const sessionCookie = (req) => {
  const secure = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const notSignedInPage = (message) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open your space from Spaces</title>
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
  <a href="${escapeHtml(DASHBOARD_URL)}">Go to your dashboard</a>
</main>
</body>
</html>`;

const tooManyFailures = (ip) => {
  const entry = failedTickets.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.since > FAILED_TICKET_WINDOW_MS) {
    failedTickets.delete(ip);
    return false;
  }
  return entry.count >= FAILED_TICKET_LIMIT;
};

const recordFailure = (ip) => {
  const entry = failedTickets.get(ip);
  if (!entry || Date.now() - entry.since > FAILED_TICKET_WINDOW_MS) failedTickets.set(ip, { count: 1, since: Date.now() });
  else entry.count += 1;
};

const sendHtml = (res, status, html, headers = {}) => {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(html);
};

const handleEnter = (req, res, url) => {
  const ip = clientIp(req);
  if (tooManyFailures(ip)) {
    return sendHtml(res, 429, notSignedInPage("Too many tries. Wait a few minutes, then open your space from your Spaces dashboard."), { "Retry-After": "900" });
  }
  if (ticketIsValid(url.searchParams.get("ticket"))) {
    failedTickets.delete(ip);
    res.writeHead(302, { "Set-Cookie": sessionCookie(req), Location: "/", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    return res.end();
  }
  recordFailure(ip);
  return sendHtml(res, 403, notSignedInPage("That link has expired or was already used. Open your space again from your Spaces dashboard."));
};

const upstreamHeaders = (req) => {
  const headers = { ...req.headers };
  if (UPSTREAM_BASIC_AUTH) headers.authorization = upstreamAuth;
  else delete headers.authorization;
  const cookie = withoutSessionCookie(req.headers.cookie);
  if (cookie) headers.cookie = cookie;
  else delete headers.cookie;
  return headers;
};

const sameOrigin = (req) => {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
};

const parseUrl = (req) => {
  try {
    return new URL(req.url, "http://localhost");
  } catch {
    return null;
  }
};

const server = http.createServer((req, res) => {
  const url = parseUrl(req);
  if (url === null) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    return res.end("Bad request");
  }

  if (url.pathname === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end("ok");
  }

  if (url.pathname === ENTER_PATH) return handleEnter(req, res, url);

  if (!loggedIn(req)) {
    if (req.method === "GET" && (req.headers["sec-fetch-dest"] === "document" || url.pathname === "/" || url.pathname === "/login")) {
      return sendHtml(res, 401, notSignedInPage("Spaces opens it for you and keeps you signed in until the space stops."));
    }
    res.writeHead(401, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
    return res.end("Open this space from your Spaces dashboard first.");
  }

  const upstream = http.request({
    host: TARGET_HOST,
    port: TARGET_PORT,
    method: req.method,
    path: req.url,
    headers: upstreamHeaders(req)
  }, (response) => {
    const headers = { ...response.headers };
    delete headers["www-authenticate"];
    res.writeHead(response.statusCode, headers);
    response.pipe(res);
  });
  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("Your space is still starting. Refresh in a few seconds.");
    } else {
      res.destroy();
    }
  });
  req.pipe(upstream);
});

server.on("upgrade", (req, socket, head) => {
  socket.on("error", () => socket.destroy());
  if (!loggedIn(req) || !sameOrigin(req)) {
    socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    return;
  }

  const upstream = net.connect(TARGET_PORT, TARGET_HOST, () => {
    const headers = upstreamHeaders(req);
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (const [name, value] of Object.entries(headers)) {
      for (const item of Array.isArray(value) ? value : [value]) lines.push(`${name}: ${item}`);
    }
    upstream.write(lines.join("\r\n") + "\r\n\r\n");
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("close", () => upstream.destroy());
  upstream.on("close", () => socket.destroy());
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Space login is listening on port ${PORT}`);
});
