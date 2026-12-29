import fs from 'fs';
import http from 'http';
import net from 'net';
import { END_PATH, ENTER_PATH, createSpaceLogin } from '../shared/space-login.mjs';
import { IDLE_SCRIPT_TAG, createActivityTracker, handleActivityRequest } from '../shared/idle.mjs';
import { unpackZip, uploadedZip } from './unpack.mjs';

const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const TARGET_PORT = Number.parseInt(process.env.TARGET_PORT, 10) || 3001;
const TARGET_HOST = '127.0.0.1';
const SECRET = process.env.SPACE_PASSWORD || '';
const USERNAME = process.env.DESKTOP_USERNAME || 'abc';
const UPSTREAM_BASIC_AUTH = process.env.UPSTREAM_BASIC_AUTH !== '0';
const DASHBOARD_URL = process.env.DASHBOARD_URL || 'https://spaces.hackclub.com';
const UNPACK_DIR = process.env.UNPACK_DIR || '';

const PING_PATH = '/__spaces/ping';
const PING_SCRIPT_PATH = '/__spaces/ping.js';
const PING_TAG = `<script src="${PING_SCRIPT_PATH}" defer></script>`;
const PASTE_SCRIPT_PATH = '/__spaces/paste.js';
const PASTE_TAG = `<script src="${PASTE_SCRIPT_PATH}"></script>`;
const SPACE_TAGS = `${PASTE_TAG}${PING_TAG}${IDLE_SCRIPT_TAG}`;

const PAGE_SCRIPTS = new Map([
  [PING_SCRIPT_PATH, fs.readFileSync(new URL('./ping.js', import.meta.url), 'utf8')],
  [PASTE_SCRIPT_PATH, fs.readFileSync(new URL('./paste.js', import.meta.url), 'utf8')],
]);

const activity = createActivityTracker();
const UPDATE_READY_FILE = process.env.SPACE_UPDATE_READY_FILE || '/tmp/spaces-update-ready';
const checkUpdate = () => activity.setUpdateReady(fs.existsSync(UPDATE_READY_FILE));
checkUpdate();
setInterval(checkUpdate, 30 * 1000).unref();

const withPing = (html) => {
  if (html.includes(PING_TAG)) return html;
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${SPACE_TAGS}</head>`);
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, `${SPACE_TAGS}</body>`);
  return html + SPACE_TAGS;
};

const isPage = (req, url) =>
  req.method === 'GET' &&
  (req.headers['sec-fetch-dest'] === 'document' || url.pathname === '/' || url.pathname.endsWith('.html'));

const upstreamAuth = `Basic ${Buffer.from(`${USERNAME}:${SECRET}`).toString('base64')}`;
const { loggedIn, handleEnter, handleEnd, closeOnSignOut, sendPage, withoutSessionCookie } = createSpaceLogin({
  secret: SECRET,
  cookieName: 'spaces_desktop_session',
  sessionLabel: 'desktop-session',
  pageTitle: 'Open your space from Spaces',
  dashboardUrl: DASHBOARD_URL,
});

const upstreamHeaders = (req) => {
  const headers = { ...req.headers };
  if (UPSTREAM_BASIC_AUTH) headers.authorization = upstreamAuth;
  else delete headers.authorization;
  const cookie = withoutSessionCookie(req.headers.cookie);
  if (cookie) headers.cookie = cookie;
  else delete headers.cookie;
  return headers;
};

const upstreamPath = (rawUrl) => rawUrl.replace(/^\/preview(\/|$|\?)/, '/proxy$1');

const sameOrigin = (req) => {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
};

const unpackLater = (file) => {
  unpackZip(file).then(
    () => console.log('Unpacked an uploaded zip'),
    (err) => console.log(`Did not unpack an uploaded zip: ${err.message}`),
  );
};

const parseUrl = (req) => {
  try {
    return new URL(req.url, 'http://localhost');
  } catch {
    return null;
  }
};

const server = http.createServer((req, res) => {
  const url = parseUrl(req);
  if (url === null) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Bad request');
  }

  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }

  if (url.pathname === ENTER_PATH) return handleEnter(req, res, url);
  if (url.pathname === END_PATH) return handleEnd(req, res, url);

  if (!loggedIn(req)) {
    if (
      req.method === 'GET' &&
      (req.headers['sec-fetch-dest'] === 'document' || url.pathname === '/' || url.pathname === '/login')
    ) {
      return sendPage(res, 401, 'Spaces opens it for you and keeps you signed in until the space stops.');
    }
    res.writeHead(401, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end('Open this space from your Spaces dashboard first.');
  }

  if (url.pathname === PING_PATH) {
    if (url.searchParams.has('ms')) activity.recordPing(url.searchParams.get('ms'));
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    return res.end();
  }

  if (PAGE_SCRIPTS.has(url.pathname)) {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(PAGE_SCRIPTS.get(url.pathname));
  }

  if (handleActivityRequest(activity, req, res, url)) return;

  const page = isPage(req, url);
  const zip = uploadedZip(req, url, UNPACK_DIR);
  const headers = upstreamHeaders(req);
  if (page) delete headers['accept-encoding'];

  const upstream = http.request(
    {
      host: TARGET_HOST,
      port: TARGET_PORT,
      method: req.method,
      path: upstreamPath(req.url),
      headers,
    },
    (response) => {
      const headers = { ...response.headers };
      delete headers['www-authenticate'];
      const html = /text\/html/i.test(headers['content-type'] ?? '') && !headers['content-encoding'];
      if (!page || !html || response.statusCode !== 200) {
        if (zip && response.statusCode < 300) response.on('end', () => unpackLater(zip));
        res.writeHead(response.statusCode, headers);
        response.pipe(res);
        return;
      }
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('error', () => res.destroy());
      response.on('end', () => {
        const body = withPing(Buffer.concat(chunks).toString('utf8'));
        delete headers.etag;
        delete headers['last-modified'];
        delete headers['transfer-encoding'];
        headers['content-length'] = Buffer.byteLength(body);
        res.writeHead(response.statusCode, headers);
        res.end(body);
      });
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Your space is still starting. Refresh in a few seconds.');
    } else {
      res.destroy();
    }
  });
  req.pipe(upstream);
});

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  if (!loggedIn(req) || !sameOrigin(req)) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }

  closeOnSignOut(req, socket);
  const upstream = net.connect(TARGET_PORT, TARGET_HOST, () => {
    const headers = upstreamHeaders(req);
    const lines = [`${req.method} ${upstreamPath(req.url)} HTTP/1.1`];
    for (const [name, value] of Object.entries(headers)) {
      for (const item of Array.isArray(value) ? value : [value]) lines.push(`${name}: ${item}`);
    }
    upstream.write(lines.join('\r\n') + '\r\n\r\n');
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('close', () => upstream.destroy());
  upstream.on('close', () => socket.destroy());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Space login is listening on port ${PORT}`);
});
