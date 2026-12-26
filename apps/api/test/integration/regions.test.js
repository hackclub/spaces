import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import * as environment from '../support/environment.js';

const { needsDatabase } = environment;

describe('space regions', { skip: needsDatabase }, () => {
  let api;
  let templates;
  let catalog;
  let request;
  let stop;

  before(async () => {
    api = await import('../support/api.js');
    templates = await import('../../src/modules/spaces/templates.service.js');
    catalog = await import('../../src/modules/spaces/catalog.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  test('the space types list suggests the region nearest to the request and lists every region', async () => {
    const cookie = await api.signIn(await api.createUser());

    const fromUs = await request('GET', '/spaces/types', { cookie, headers: { 'x-vercel-ip-continent': 'NA' } });
    assert.equal(fromUs.status, 200);
    assert.equal(fromUs.body.data.suggestedRegion, 'iad1');
    assert.deepEqual(
      fromUs.body.data.regions.map((region) => [region.id, region.offered]),
      [
        ['iad1', true],
        ['sfo1', true],
        ['fra1', true],
        ['arn1', false],
        ['bom1', true],
        ['syd1', true],
      ],
    );

    const fromCalifornia = await request('GET', '/spaces/types', {
      cookie,
      headers: { 'x-vercel-ip-continent': 'NA', 'x-vercel-ip-latitude': '34.05', 'x-vercel-ip-longitude': '-118.24' },
    });
    assert.equal(fromCalifornia.body.data.suggestedRegion, 'sfo1');

    const fromIndia = await request('GET', '/spaces/types', {
      cookie,
      headers: { 'x-vercel-ip-continent': 'AS', 'x-vercel-ip-country': 'IN' },
    });
    assert.equal(fromIndia.body.data.suggestedRegion, 'bom1');

    const unknown = await request('GET', '/spaces/types', { cookie });
    assert.equal(unknown.body.data.suggestedRegion, 'fra1');
  });

  test('creating a space in a region that is not offered is refused before anything is set up', async () => {
    const cookie = await api.signIn(await api.createUser());
    const response = await request('POST', '/spaces', {
      cookie,
      body: { type: 'code-server', name: 'robot', region: 'arn1' },
    });
    assert.equal(response.status, 400);
    assert.equal(
      await api
        .pg('spaces')
        .count('* as n')
        .first()
        .then((row) => Number(row.n)),
      0,
    );
  });

  test('templates count as ready only in the regions they were built in', async () => {
    const config = catalog.spaceConfigs.blender;
    await api.pg('space_type_templates').insert({
      type: 'blender',
      region: 'iad1',
      source: templates.templateSource(config),
      snapshot_id: 'snap_test_iad1',
    });

    const ready = await templates.readyTemplateRegions(catalog.spaceConfigs);
    assert.deepEqual(ready.get('blender'), ['iad1']);
    assert.equal((await templates.findTemplate('blender', config, 'iad1'))?.snapshot_id, 'snap_test_iad1');
    assert.equal(await templates.findTemplate('blender', config, 'bom1'), null);

    const types = catalog.availableSpaceTypes({}, { readyRegions: ready, region: 'iad1' });
    const blender = types.find((type) => type.value === 'blender');
    assert.equal(blender.ready, true);
    assert.deepEqual(blender.readyRegions, ['iad1']);
    assert.equal(
      catalog.availableSpaceTypes({}, { readyRegions: ready, region: 'arn1' }).find((t) => t.value === 'blender').ready,
      false,
    );
  });

  test('your spaces list says which region each space runs in', async () => {
    const user = await api.createUser();
    await api.createSpace(user, { region: 'bom1', sandbox_name: `space-test-region-${user.id}` });
    const list = await request('GET', '/spaces', { cookie: await api.signIn(user) });
    assert.equal(list.status, 200);
    assert.equal(list.body.data.spaces[0].region, 'bom1');
  });
});
