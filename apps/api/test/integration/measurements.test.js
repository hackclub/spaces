import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import * as environment from '../support/environment.js';

const { needsDatabase } = environment;

describe('ping and start time measurements', { skip: needsDatabase }, () => {
  let api;
  let measurements;
  let retention;
  let request;
  let stop;

  before(async () => {
    api = await import('../support/api.js');
    measurements = await import('../../src/modules/spaces/measurements.repo.js');
    retention = await import('../../src/modules/admin/retention.service.js');
    await api.resetDatabase();
    ({ request, stop } = await api.startApi());
  });

  after(() => stop?.());

  test('admins with usage access see ping by country and times by type and region', async () => {
    const { recordMeasurement } = measurements;
    for (const valueMs of [40, 50, 60]) {
      await recordMeasurement({ kind: 'ping', type: 'kicad', region: 'arn1', country: 'GB', valueMs });
    }
    await recordMeasurement({ kind: 'ping', type: 'kicad', region: 'iad1', country: null, valueMs: 90 });
    await recordMeasurement({
      kind: 'start',
      type: 'kicad',
      region: 'arn1',
      valueMs: 8000,
      ok: true,
      steps: { 'start machine': 2000, 'start app': 5000 },
    });
    await recordMeasurement({
      kind: 'start',
      type: 'kicad',
      region: 'arn1',
      valueMs: 12000,
      ok: true,
      steps: { 'start app': 9000 },
    });
    await recordMeasurement({
      kind: 'start',
      type: 'kicad',
      region: 'arn1',
      valueMs: 300000,
      ok: false,
      steps: { 'start app': 290000 },
    });
    await recordMeasurement({ kind: 'create', type: 'code-server', region: 'bom1', valueMs: 20000, ok: true });
    await recordMeasurement({ kind: 'ping', type: 'kicad', region: 'arn1', valueMs: Number.NaN });
    await recordMeasurement({ kind: 'nap', type: 'kicad', region: 'arn1', valueMs: 5 });

    const admin = await api.createUser();
    await api.giveRole(admin, await api.createRole({ permissions: ['usage.view'] }));
    const response = await request('GET', '/admin/measurements?days=7', { cookie: await api.signIn(admin) });

    assert.equal(response.status, 200);
    const { pings, timings } = response.body.data;
    assert.deepEqual(pings[0], { country: 'GB', region: 'arn1', samples: 3, p50_ms: 50, p95_ms: 59 });
    assert.equal(pings.length, 2);
    const kicadStarts = timings.find((row) => row.kind === 'start' && row.type === 'kicad');
    assert.deepEqual(kicadStarts, {
      kind: 'start',
      type: 'kicad',
      region: 'arn1',
      count: 3,
      failures: 1,
      p50_ms: 10000,
      p95_ms: 11800,
      steps: [
        { step: 'start app', count: 2, p50_ms: 7000 },
        { step: 'start machine', count: 1, p50_ms: 2000 },
      ],
    });
    assert.deepEqual(timings.find((row) => row.kind === 'create').steps, []);
    assert.equal(timings.length, 2);
  });

  test('measurements are deleted after 90 days', async () => {
    await api.pg('space_measurements').insert({
      kind: 'ping',
      type: 'kicad',
      region: 'arn1',
      value_ms: 70,
      created_at: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
    });
    const before = Number((await api.pg('space_measurements').count('* as n').first()).n);
    const { spaceMeasurements } = await retention.applyRetention();
    assert.equal(spaceMeasurements, 1);
    assert.equal(Number((await api.pg('space_measurements').count('* as n').first()).n), before - 1);
  });
});
