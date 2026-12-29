import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import * as environment from '../support/environment.js';
import { finished } from '../support/commands.js';
import { neverAnswers, speedUpLimits } from '../support/limits.js';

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

    assert.deepEqual(calls.sort(), regions.OFFERED_REGION_IDS.map((region) => `kicad@${region}`).sort());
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

  test('types that only run from their image are never built and count as ready everywhere', async () => {
    const built = new Set();
    const build = async (type, region) => {
      built.add(type);
      return { type, region };
    };
    await templates.rebuildTemplates(catalog.spaceConfigs, { force: true, build });
    assert.ok(built.has('kicad'));
    assert.ok(!built.has('intellij'));
    const ready = await templates.readyTemplateRegions(catalog.spaceConfigs);
    assert.deepEqual(ready.get('intellij'), [...regions.OFFERED_REGION_IDS]);
  });

  test('a build that gets no answer keeps the old template and says so', async (t) => {
    speedUpLimits(t);
    const { Sandbox, Snapshot } = await import('@vercel/sandbox');
    t.mock.method(Sandbox, 'create', async () => ({
      runCommand: async () => finished({ stdout: '{}' }),
      snapshot: neverAnswers,
      delete: async () => {},
    }));
    const removed = t.mock.method(Snapshot, 'get', async () => assert.fail('the old template was removed'));
    const old = {
      type: 'kicad',
      region: 'fra1',
      source: templates.templateSource(catalog.spaceConfigs.kicad),
      snapshot_id: 'snap_old',
      built_at: new Date(),
    };
    await api.pg('space_type_templates').insert(old);

    const { status, body } = await request('GET', '/cron/templates/build?type=kicad&region=fra1', {
      headers: { authorization: 'Bearer test-cron-secret' },
    });

    assert.equal(status, 503);
    assert.match(body.message, /kicad template in fra1 was not rebuilt/);
    assert.equal((await templates.findTemplate('kicad', catalog.spaceConfigs.kicad, 'fra1')).snapshot_id, 'snap_old');
    assert.equal(removed.mock.callCount(), 0);
    await api.pg('space_type_templates').del();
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

  const rebuildLogs = (user) => api.pg('admin_actions').where({ actor_id: user.id, action: 'rebuild_templates' });

  const loggedRebuild = async (user) => {
    for (let tries = 0; tries < 100; tries += 1) {
      const [entry] = await rebuildLogs(user);
      if (entry) return typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return assert.fail('the rebuild never reached the admin log');
  };

  test('a rebuild can be started without waiting, and its result goes in the admin log', async () => {
    const user = await api.createUser();
    await api.giveRole(user, await api.createRole({ permissions: ['templates.manage'] }));
    const cookie = await api.signIn(user);
    const rebuild = (body) => request('POST', '/admin/templates/rebuild', { cookie, body });

    assert.equal((await rebuild({ type: 'code-server', wait: false })).status, 400);
    assert.equal((await rebuild({ type: 'kicad', wait: 'no' })).status, 400);
    assert.equal((await rebuildLogs(user)).length, 0);

    const started = await rebuild({ type: 'kicad', wait: false });
    assert.equal(started.status, 202);
    assert.match(started.body.message, /KiCad/);
    const { templates: logged } = await loggedRebuild(user);
    assert.deepEqual(logged.map((entry) => entry.region).sort(), [...regions.OFFERED_REGION_IDS].sort());
  });

  test('the rebuild endpoint needs the cron secret, a real user and a desktop type or none', async () => {
    const headers = { authorization: 'Bearer test-cron-secret' };
    const user = await api.createUser();
    const rebuild = (query, sent = {}) => request('GET', `/cron/templates/rebuild?${query}`, { headers, ...sent });

    assert.equal((await rebuild(`user=${user.id}&type=kicad`, { headers: {} })).status, 401);
    assert.equal((await rebuild('type=kicad')).status, 400);
    assert.equal((await rebuild('type=kicad&user=999999')).status, 400);
    assert.equal((await rebuild(`type=code-server&user=${user.id}`)).status, 400);

    assert.equal((await rebuild(`type=kicad&user=${user.id}`)).status, 200);
    assert.equal((await rebuildLogs(user)).length, 1);
  });
});
