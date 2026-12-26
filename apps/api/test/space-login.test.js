import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ENTER_PATH as API_ENTER_PATH,
  createSpaceTicket,
  newSpaceSecret,
  spaceEnterUrl,
} from '../src/lib/space-tickets.js';
import { ENTER_PATH, createTicketVerifier } from '../../space-runtime/shared/space-login.mjs';

const apps = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('space tickets', () => {
  test('the API sends tickets to the path the space login listens on', () => {
    assert.equal(API_ENTER_PATH, ENTER_PATH);
  });

  test('the API never imports space runtime code, since the deploy bundler would rewrite those files before they are uploaded', () => {
    const source = path.join(apps, 'api/src');
    const offenders = fs
      .readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(c|m)?js$/.test(file))
      .filter((file) =>
        /(?:import|export)[^'"]*from\s*['"][^'"]*space-runtime\/|import\(\s*['"][^'"]*space-runtime\//.test(
          fs.readFileSync(path.join(source, file), 'utf8'),
        ),
      );
    assert.deepEqual(offenders, []);
  });

  test('a ticket from the API opens the space once', () => {
    const secret = newSpaceSecret();
    const verify = createTicketVerifier(secret);
    const ticket = createSpaceTicket(secret);
    assert.equal(verify(ticket), true);
    assert.equal(verify(ticket), false);
  });

  test('tickets for another space, expired or changed tickets are refused', () => {
    const secret = newSpaceSecret();
    const verify = createTicketVerifier(secret);
    assert.equal(verify(createSpaceTicket(newSpaceSecret())), false);
    assert.equal(verify(createSpaceTicket(secret, -1000)), false);

    const [payload, signature] = createSpaceTicket(secret).split('.');
    const changed = Buffer.from(JSON.stringify({ e: Date.now() + 3600000, n: 'x' })).toString('base64url');
    assert.equal(verify(`${changed}.${signature}`), false);
    assert.equal(verify(`${payload}.${signature}.extra`), false);
    assert.equal(verify(payload), false);
    assert.equal(verify(undefined), false);
  });

  test('a space without a secret refuses every ticket', () => {
    assert.equal(createTicketVerifier('')(createSpaceTicket('')), false);
  });
});

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
      server.close(() => resolve(port));
    });
  });

const request = (port, pathname, headers = {}) =>
  new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
  });

const post = (port, pathname, headers = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: 'POST', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });

const waitForHealth = async (port) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await request(port, '/healthz')).status === 200) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`Nothing answered on port ${port}`);
};

const startServer = async (script, env) => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(apps, script)], {
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: 'ignore',
  });
  await waitForHealth(port);
  return { port, child };
};

const signIn = async (port, secret) => {
  const enter = new URL(spaceEnterUrl(`http://127.0.0.1:${port}`, secret));
  const response = await request(port, `${enter.pathname}${enter.search}`);
  assert.equal(response.status, 302);
  return response.headers['set-cookie'][0].split(';')[0];
};

describe('in-space login servers', () => {
  const secret = newSpaceSecret();
  const children = [];
  let upstream;
  const upgrades = [];
  let desktop;
  let love;
  let dataDir;

  before(async () => {
    const upstreamPort = await freePort();
    upstream = http.createServer((req, res) => {
      if (req.url === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ETag: '"page"' });
        res.end(
          `<html><head><title>Desktop</title></head><body>${req.headers['accept-encoding'] ?? 'identity'}</body></html>`,
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          url: req.url,
          authorization: req.headers.authorization ?? null,
          cookie: req.headers.cookie ?? null,
        }),
      );
    });
    upstream.on('upgrade', (req, socket) => {
      upgrades.push(req.url);
      socket.destroy();
    });
    await new Promise((resolve) => upstream.listen(upstreamPort, '127.0.0.1', resolve));

    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-love-'));
    desktop = await startServer('space-runtime/desktop/server.mjs', {
      SPACE_PASSWORD: secret,
      TARGET_PORT: String(upstreamPort),
      UPSTREAM_BASIC_AUTH: '1',
      SPACE_ACTIVITY_FILE: path.join(dataDir, 'desktop-activity.json'),
      SPACE_IDLE_LIMIT_MS: String(30 * 60 * 1000),
    });
    love = await startServer('space-runtime/love/server.mjs', {
      SPACE_PASSWORD: secret,
      CUPID_DIR: path.join(apps, 'web/public/love'),
      DATA_DIR: dataDir,
      WAKATIME_CLI: '',
      SPACE_ACTIVITY_FILE: path.join(dataDir, 'love-activity.json'),
    });
    children.push(desktop.child, love.child);
  });

  after(async () => {
    for (const child of children) child.kill();
    await new Promise((resolve) => upstream?.close(resolve) ?? resolve());
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('the desktop login asks for a ticket, then passes requests through without its own cookie', async () => {
    const before = await request(desktop.port, '/');
    assert.equal(before.status, 401);
    assert.match(before.body, /Open your space from Spaces/);

    const cookie = await signIn(desktop.port, secret);
    assert.match(cookie, /^spaces_desktop_session=/);

    const inside = await request(desktop.port, '/', { cookie: `${cookie}; other=1` });
    assert.equal(inside.status, 200);
    const seen = JSON.parse(inside.body);
    assert.equal(seen.cookie, 'other=1');
    assert.equal(seen.authorization, `Basic ${Buffer.from(`abc:${secret}`).toString('base64')}`);
  });

  test('the desktop page gets the ping indicator, and the ping endpoint answers only signed-in visitors', async () => {
    assert.equal((await request(desktop.port, '/__spaces/ping')).status, 401);
    assert.equal((await request(desktop.port, '/__spaces/ping.js')).status, 401);

    const cookie = await signIn(desktop.port, secret);
    const ping = await request(desktop.port, '/__spaces/ping', { cookie });
    assert.equal(ping.status, 204);
    assert.equal(ping.headers['cache-control'], 'no-store');

    const script = await request(desktop.port, '/__spaces/ping.js', { cookie });
    assert.equal(script.status, 200);
    assert.match(script.headers['content-type'], /javascript/);
    assert.doesNotThrow(() => new Function(script.body));

    const page = await request(desktop.port, '/index.html', { cookie, 'accept-encoding': 'gzip, br' });
    assert.equal(page.status, 200);
    assert.match(
      page.body,
      /<script src="\/__spaces\/ping\.js" defer><\/script><script src="\/__spaces\/idle\.js" defer><\/script><\/head>/,
    );
    assert.match(page.body, /<body>identity<\/body>/);
    assert.equal(page.headers.etag, undefined);
    assert.equal(Number(page.headers['content-length']), Buffer.byteLength(page.body));

    const json = await request(desktop.port, '/', { cookie });
    assert.doesNotMatch(json.body, /ping\.js/);
  });

  for (const { name, server, file, pagePath } of [
    { name: 'desktop', server: () => desktop, file: 'desktop-activity.json', pagePath: '/index.html' },
    { name: 'LÖVE', server: () => love, file: 'love-activity.json', pagePath: '/' },
  ]) {
    test(`the ${name} login records activity and reports when the space will stop, only for signed-in visitors`, async () => {
      const { port } = server();
      assert.equal((await request(port, '/__spaces/status')).status, 401);
      assert.equal((await post(port, '/__spaces/activity')).status, 401);
      const before = JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8'));

      const cookie = await signIn(port, secret);
      const status = await request(port, '/__spaces/status', { cookie });
      assert.equal(status.status, 200);
      assert.equal(status.headers['cache-control'], 'no-store');
      const body = JSON.parse(status.body);
      assert.equal(body.idleLimitMs, 30 * 60 * 1000);
      assert.equal(body.maxRunMs, 8 * 60 * 60 * 1000);
      assert.ok(body.idleStopAt > body.now && body.limitStopAt > body.idleStopAt);

      await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal((await post(port, '/__spaces/activity', { cookie })).status, 204);
      const after = JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8'));
      assert.ok(after.lastInput > before.lastInput);
      assert.equal(after.startedAt, before.startedAt);

      const script = await request(port, '/__spaces/idle.js', { cookie });
      assert.equal(script.status, 200);
      assert.match(script.headers['content-type'], /javascript/);
      assert.doesNotThrow(() => new Function(script.body));

      const page = await request(port, pagePath, { cookie });
      assert.match(page.body, /<script src="\/__spaces\/idle\.js" defer><\/script>/);
    });
  }

  test('/preview/ reaches the same port preview as /proxy/, only for signed-in visitors', async () => {
    assert.equal((await request(desktop.port, '/preview/3000/')).status, 401);

    const cookie = await signIn(desktop.port, secret);
    const seen = async (pathname) => JSON.parse((await request(desktop.port, pathname, { cookie })).body).url;
    assert.equal(await seen('/preview/3000/app/page?x=1'), '/proxy/3000/app/page?x=1');
    assert.equal(await seen('/preview?x=1'), '/proxy?x=1');
    assert.equal(await seen('/proxy/3000/'), '/proxy/3000/');
    assert.equal(await seen('/previewer/3000/'), '/previewer/3000/');
    assert.equal(await seen('/files/preview/3000/'), '/files/preview/3000/');

    const socket = net.connect(desktop.port, '127.0.0.1');
    await new Promise((resolve) => socket.on('connect', resolve));
    socket.write(
      [
        'GET /preview/3000/live HTTP/1.1',
        `Host: 127.0.0.1:${desktop.port}`,
        `Cookie: ${cookie}`,
        'Connection: Upgrade',
        'Upgrade: websocket',
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        '',
        '',
      ].join('\r\n'),
    );
    await new Promise((resolve) => socket.on('close', resolve));
    assert.deepEqual(upgrades, ['/proxy/3000/live']);
  });

  test('the LÖVE editor asks for a ticket, then opens its project API', async () => {
    const before = await request(love.port, '/');
    assert.equal(before.status, 401);
    assert.match(before.body, /Open your LÖVE space from Spaces/);

    const cookie = await signIn(love.port, secret);
    assert.match(cookie, /^spaces_session=/);

    const projects = await request(love.port, '/api/projects', { cookie });
    assert.equal(projects.status, 200);
    assert.deepEqual(JSON.parse(projects.body), []);
  });

  test('a used or wrong ticket is refused', async () => {
    const ticket = createSpaceTicket(secret);
    assert.equal((await request(love.port, `/__spaces/enter?ticket=${ticket}`)).status, 302);
    assert.equal((await request(love.port, `/__spaces/enter?ticket=${ticket}`)).status, 403);
    assert.equal(
      (await request(desktop.port, `/__spaces/enter?ticket=${createSpaceTicket(newSpaceSecret())}`)).status,
      403,
    );
  });
});
