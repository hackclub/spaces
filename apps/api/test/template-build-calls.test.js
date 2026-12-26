import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInOwnCall, rebuildInOwnCall } from '../src/modules/spaces/templates.service.js';

const answer = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

test('a template build goes to its own call with the cron secret', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return answer(200, { success: true, data: { type: 'kicad', region: 'fra1', snapshotId: 'snap_1' } })();
  };
  const result = await buildInOwnCall('kicad', 'fra1', { origin: 'https://spaces.example', secret: 's3', fetchImpl });
  assert.deepEqual(result, { type: 'kicad', region: 'fra1', snapshotId: 'snap_1' });
  assert.equal(calls[0].url, 'https://spaces.example/api/v1/cron/templates/build?type=kicad&region=fra1');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer s3');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
});

test("a failed build call reports the build's own error", async () => {
  await assert.rejects(
    buildInOwnCall('kicad', 'fra1', {
      origin: 'https://spaces.example',
      secret: 's3',
      fetchImpl: answer(500, { success: false, error: "couldn't build spaces-kicad" }),
    }),
    /couldn't build spaces-kicad/,
  );
  await assert.rejects(
    buildInOwnCall('kicad', 'fra1', {
      origin: 'https://spaces.example',
      secret: 's3',
      fetchImpl: async () => ({
        ok: false,
        status: 504,
        json: async () => {
          throw new Error('not json');
        },
      }),
    }),
    /answered 504/,
  );
});

test('a rebuild nobody waits for is handed to its own call, which only has to start', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return { ok: true, status: 200, json: () => assert.fail('the answer should not be waited for') };
  };
  await rebuildInOwnCall('kicad', 7, { origin: 'https://spaces.example', secret: 's3', fetchImpl });
  await rebuildInOwnCall(null, 7, { origin: 'https://spaces.example', secret: 's3', fetchImpl });
  assert.deepEqual(
    calls.map((call) => call.url),
    [
      'https://spaces.example/api/v1/cron/templates/rebuild?type=kicad&user=7',
      'https://spaces.example/api/v1/cron/templates/rebuild?user=7',
    ],
  );
  assert.equal(calls[0].options.headers.Authorization, 'Bearer s3');

  await assert.rejects(
    rebuildInOwnCall('kicad', 7, {
      origin: 'https://spaces.example',
      secret: 's3',
      fetchImpl: async () => ({ ok: false, status: 401 }),
    }),
    /answered 401/,
  );
});
