import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import * as environment from '../support/environment.js';

const { needsDatabase } = environment;

describe('template rebuilds', { skip: needsDatabase }, () => {
  let api;
  let templates;
  let catalog;
  let regions;
  let request;
  let stop;

  before(async () => {
    api = await import('../support/api.js');
    templates = await import('../../src/modules/spaces/templates.service.js');
    catalog = await import('../../src/modules/spaces/catalog.js');
    regions = await import('../../src/modules/spaces/regions.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  test('every type and region is built separately and one failure does not sink the rest', async () => {
    const calls = [];
    const build = async (type, region) => {
      calls.push(`${type}@${region}`);
      if (type === 'kicad' && region === regions.OFFERED_REGION_IDS[0]) throw new Error('the kicad build failed');
      return { type, region, snapshotId: `snap_${type}_${region}` };
    };
    const results = await templates.rebuildTemplates(catalog.spaceConfigs, { force: true, only: 'kicad', build });

    assert.deepEqual(
      calls.sort(),
      regions.OFFERED_REGION_IDS.map((region) => `kicad@${region}`),
    );
    assert.equal(results.length, regions.OFFERED_REGION_IDS.length);
    assert.deepEqual(
      results.find((result) => !result.ok),
      {
        ok: false,
        type: 'kicad',
        region: regions.OFFERED_REGION_IDS[0],
        error: 'the kicad build failed',
      },
    );
    assert.equal(results.filter((result) => result.ok).length, regions.OFFERED_REGION_IDS.length - 1);
  });

  test('the single-build endpoint needs the cron secret and a desktop type in a known region', async () => {
    const auth = { authorization: 'Bearer test-cron-secret' };
    assert.equal((await request('GET', '/cron/templates/build?type=kicad&region=iad1')).status, 401);
    assert.equal(
      (await request('GET', '/cron/templates/build?type=code-server&region=iad1', { headers: auth })).status,
      400,
    );
    assert.equal(
      (await request('GET', '/cron/templates/build?type=kicad&region=mars1', { headers: auth })).status,
      400,
    );
  });
});
