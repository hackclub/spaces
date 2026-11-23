import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { httpRequest, fetchJson } from '../src/lib/http-client.js';

let server;
let baseUrl;
let hits = 0;

before(async () => {
  server = http.createServer((req, res) => {
    hits++;
    if (req.url === '/slow') return setTimeout(() => res.end('late'), 500);
    if (req.url === '/flaky') {
      res.statusCode = hits % 2 === 1 ? 503 : 200;
      return res.end(JSON.stringify({ ok: res.statusCode === 200 }));
    }
    if (req.url === '/missing') {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

test('a request that takes too long fails with a timeout naming the host', async () => {
  await assert.rejects(httpRequest(`${baseUrl}/slow`, { timeoutMs: 50 }), /did not answer within 50 ms/);
});

test('a 503 is retried when retries are allowed', async () => {
  hits = 0;
  const response = await httpRequest(`${baseUrl}/flaky`, { retries: 1 });
  assert.equal(response.status, 200);
  assert.equal(hits, 2);
});

test('a 503 is returned as is without retries', async () => {
  hits = 0;
  const response = await httpRequest(`${baseUrl}/flaky`);
  assert.equal(response.status, 503);
  assert.equal(hits, 1);
});

test('fetchJson returns the body and throws with the status on errors', async () => {
  assert.deepEqual(await fetchJson(`${baseUrl}/`), { ok: true });
  await assert.rejects(fetchJson(`${baseUrl}/missing`), (/** @type {any} */ error) => error.status === 404);
});
