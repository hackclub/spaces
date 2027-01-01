import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { OFFERED_REGION_IDS } from '../src/modules/spaces/regions.js';
import { regionsDown, regionsToTest, spacesHealth } from '../src/modules/spaces/space-health.js';

const now = Date.parse('2027-01-01T03:00:00Z');
const MINUTE = 60 * 1000;

const result = (kind, region, ok, minutesAgo) => ({
  kind,
  region,
  ok,
  created_at: new Date(now - minutesAgo * MINUTE),
});
const worked = (region, minutesAgo, kind = 'start') => result(kind, region, true, minutesAgo);
const failed = (region, minutesAgo, kind = 'start') => result(kind, region, false, minutesAgo);
const passed = (region, minutesAgo) => result('test', region, true, minutesAgo);
const broke = (region, minutesAgo) => result('test', region, false, minutesAgo);

const due = (results, paused = false) => regionsToTest(results, { now, paused });
const health = (results, paused = false) => spacesHealth(results, { now, paused });
const UP = { up: true, regions: [] };

describe('which regions get a test space', () => {
  test('a region whose latest two tries failed is tested, while a working one is left alone', () => {
    const results = [failed('bom1', 4), failed('bom1', 9), worked('fra1', 1), worked('fra1', 6)];
    assert.deepEqual(due(results), ['bom1']);
  });

  test('creates and starts are judged apart, so starts that work never hide broken creates', () => {
    const creates = [failed('bom1', 4, 'create'), failed('bom1', 9, 'create')];
    assert.deepEqual(due([...creates, worked('bom1', 1), worked('bom1', 6)]), ['bom1']);
    assert.deepEqual(due([failed('bom1', 4, 'create'), failed('bom1', 9), worked('fra1', 1)]), []);
    assert.deepEqual(due([...creates, worked('bom1', 1, 'create')]), []);
  });

  test('one failure, or a failure after a success, is not enough', () => {
    assert.deepEqual(due([failed('bom1', 4), worked('fra1', 1)]), []);
    assert.deepEqual(due([failed('bom1', 4), worked('bom1', 9), failed('bom1', 12)]), []);
    assert.deepEqual(due([worked('bom1', 4), failed('bom1', 9), failed('bom1', 12)]), []);
  });

  test('the two failures count for six hours', () => {
    assert.deepEqual(due([failed('syd1', 2), failed('syd1', 359), worked('fra1', 1)]), ['syd1']);
    assert.deepEqual(due([failed('syd1', 2), failed('syd1', 360), worked('fra1', 1)]), []);
  });

  test('someone retrying a broken space causes a new test only after a new failure', () => {
    const retries = [failed('bom1', 10), failed('bom1', 12), worked('fra1', 1)];
    assert.deepEqual(due([...retries, passed('bom1', 8)]), []);
    assert.deepEqual(due([...retries, passed('bom1', 8), failed('bom1', 3)]), ['bom1']);
  });

  test('a region whose last test failed is tested until one passes', () => {
    assert.deepEqual(due([broke('sfo1', 5), worked('fra1', 1)]), ['sfo1']);
    assert.deepEqual(due([passed('sfo1', 5), broke('sfo1', 10), broke('sfo1', 15), worked('fra1', 1)]), []);
  });

  test('people starting spaces does not end the testing of a region', () => {
    assert.deepEqual(due([worked('sfo1', 2), broke('sfo1', 5), broke('sfo1', 10)]), ['sfo1']);
  });

  test('regions that stopped taking new spaces are tested when starts fail there', () => {
    assert.deepEqual(due([failed('arn1', 2), failed('arn1', 5), worked('fra1', 1)]), ['arn1']);
    assert.deepEqual(due([failed('xyz1', 2), failed('xyz1', 5), worked('fra1', 1)]), []);
  });

  test('several failing regions are tested together', () => {
    const results = [broke('bom1', 5), failed('iad1', 2), failed('iad1', 3)];
    assert.deepEqual(due(results), ['iad1', 'bom1']);
  });

  test('a quiet hour gets one test, and a success or a test in the past hour prevents it', () => {
    assert.equal(due([]).length, 1);
    assert.equal(due([worked('fra1', 61), passed('iad1', 60)]).length, 1);
    assert.deepEqual(due([worked('fra1', 59)]), []);
    assert.deepEqual(due([passed('iad1', 59)]), []);
    assert.equal(due([failed('fra1', 5)]).length, 1);
  });

  test('quiet hours take every offered region in turn', () => {
    const tests = [];
    const order = [];
    for (let hour = OFFERED_REGION_IDS.length * 2; hour > 0; hour--) {
      const at = now - hour * 65 * MINUTE;
      const [region, ...others] = regionsToTest(tests, { now: at, paused: false });
      assert.deepEqual(others, []);
      order.push(region);
      tests.push({ kind: 'test', region, ok: true, created_at: new Date(at) });
    }
    assert.deepEqual(order, [...OFFERED_REGION_IDS, ...OFFERED_REGION_IDS]);
  });

  test('nothing is tested while creation is paused', () => {
    assert.deepEqual(due([], true), []);
    assert.deepEqual(due([broke('bom1', 5), failed('iad1', 2), failed('iad1', 3)], true), []);
  });
});

describe('whether spaces are up', () => {
  test('two failed tests in a row make their region down, and only that one', () => {
    assert.deepEqual(health([broke('bom1', 1), broke('bom1', 6), worked('fra1', 1)]), { up: false, regions: ['bom1'] });
    assert.deepEqual(health([broke('bom1', 1), passed('bom1', 6), broke('bom1', 11)]), UP);
    assert.deepEqual(health([broke('bom1', 1)]), UP);
  });

  test('people failing to start spaces never make a region down', () => {
    const retries = Array.from({ length: 10 }, (_, minutesAgo) => failed('bom1', minutesAgo));
    assert.deepEqual(health([...retries, passed('bom1', 12)]), UP);
    assert.deepEqual(health([...retries, broke('bom1', 3)]), UP);
  });

  test('only a passed test brings the region back', () => {
    const down = [broke('bom1', 5), broke('bom1', 10)];
    assert.deepEqual(health([passed('bom1', 1), ...down]), UP);
    assert.equal(health([worked('bom1', 1), worked('bom1', 2, 'create'), ...down]).up, false);
    assert.equal(health([passed('fra1', 1), ...down]).up, false);
  });

  test('two hours without a test or a success means the check stopped', () => {
    const stopped = { up: false, regions: [] };
    assert.deepEqual(health([]), stopped);
    assert.deepEqual(health([worked('fra1', 120), passed('iad1', 121), failed('fra1', 2)]), stopped);
    assert.deepEqual(health([worked('fra1', 119)]), UP);
    assert.deepEqual(health([passed('iad1', 119)]), UP);
    assert.deepEqual(health([broke('iad1', 119)]), UP);
  });

  test('nothing is down while creation is paused, since no test can pass', () => {
    const down = [broke('bom1', 5), broke('bom1', 10)];
    assert.deepEqual(health([], true), UP);
    assert.deepEqual(health(down, true), UP);
    assert.deepEqual(regionsDown(down, { paused: true }), []);
    assert.deepEqual(regionsDown(down, { paused: false }), ['bom1']);
  });
});
