import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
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

  describe('what is wrong right now', () => {
    const MINUTE = 60 * 1000;
    const DAY = 24 * 60 * MINUTE;
    let cookie;

    const measured = (kind, region, valueMs, ago, { ok = true, type = 'code-server' } = {}) => ({
      kind,
      type,
      region,
      ok,
      value_ms: valueMs,
      created_at: new Date(Date.now() - ago),
    });
    const many = (count, make) => Array.from({ length: count }, (_, index) => make(index));
    const save = (...rows) => api.pg('space_measurements').insert(rows.flat());
    const shown = async (days) => {
      const { status, body } = await request('GET', `/admin/measurements?days=${days}`, { cookie });
      assert.equal(status, 200);
      return body.data;
    };

    before(async () => {
      const admin = await api.createUser();
      await api.giveRole(admin, await api.createRole({ permissions: ['usage.view'] }));
      cookie = await api.signIn(admin);
    });

    beforeEach(() => api.pg('space_measurements').del());

    test('nothing wrong gives two empty lists', async () => {
      await save(many(20, (index) => measured('start', 'bom1', 3400, index * 60 * MINUTE)));
      const { failing, slow } = await shown(7);
      assert.deepEqual([failing, slow], [[], []]);
    });

    test('slow VS Code starts are shown whatever the period', async () => {
      await save(
        many(3, (index) => measured('start', 'bom1', 18200, index * MINUTE)),
        many(3, (index) => measured('start', 'fra1', 90000, index * MINUTE, { type: 'kicad' })),
        many(3, (index) => measured('start', 'bom1', 200000, index * MINUTE, { ok: false })),
        many(12, (index) => measured('start', 'bom1', 3400, 2 * DAY + index * MINUTE)),
        many(12, (index) => measured('start', 'fra1', 9000, 2 * DAY + index * MINUTE, { type: 'kicad' })),
      );
      const expected = [{ kind: 'start', region: 'bom1', place: 'Mumbai', recent_ms: 18200, usual_ms: 3400 }];
      for (const days of [1, 7, 30]) assert.deepEqual((await shown(days)).slow, expected);
    });

    test('a region that is down is shown as failing, and not as slow', async () => {
      await save(
        measured('test', 'bom1', 90000, MINUTE, { ok: false }),
        measured('test', 'bom1', 90000, 6 * MINUTE, { ok: false }),
        many(3, (index) => measured('start', 'bom1', 18200, 60 * MINUTE + index * MINUTE)),
        many(3, (index) => measured('create', 'iad1', 48000, index * MINUTE)),
        many(12, (index) => measured('start', 'bom1', 3400, 2 * DAY + index * MINUTE)),
        many(12, (index) => measured('create', 'iad1', 12000, 2 * DAY + index * MINUTE)),
      );
      const { failing, slow } = await shown(7);
      assert.deepEqual(failing, [{ region: 'bom1', place: 'Mumbai' }]);
      assert.deepEqual(slow, [
        { kind: 'create', region: 'iad1', place: 'Washington, D.C.', recent_ms: 48000, usual_ms: 12000 },
      ]);
    });

    test('test spaces stay out of the pings and times', async () => {
      await save(measured('test', 'bom1', 4000, MINUTE), measured('start', 'bom1', 3400, MINUTE));
      const { pings, timings } = await shown(1);
      assert.deepEqual(pings, []);
      assert.deepEqual(
        timings.map(({ kind, count, p50_ms }) => ({ kind, count, p50_ms })),
        [{ kind: 'start', count: 1, p50_ms: 3400 }],
      );
    });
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
