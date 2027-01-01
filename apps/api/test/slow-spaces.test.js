import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slowSpaces } from '../src/modules/spaces/slow-spaces.js';

const now = Date.parse('2027-01-01T12:00:00Z');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const times = (values, { kind = 'start', region = 'bom1', ago = 30 * MINUTE, apart = MINUTE } = {}) =>
  values.map((value_ms, index) => ({ kind, region, value_ms, created_at: new Date(now - ago - index * apart) }));
const usual = (ms, options = {}, count = 10) => times(Array(count).fill(ms), { ago: DAY, apart: HOUR, ...options });
const slow = (...groups) => slowSpaces(groups.flat(), { now });

test('a start time over twice the usual and over 15 seconds is slow', () => {
  assert.deepEqual(slow(times([17000, 18200, 40000]), usual(3400)), [
    { kind: 'start', region: 'bom1', recent_ms: 18200, usual_ms: 3400 },
  ]);
});

test('exactly twice the usual, or exactly 15 seconds, is not slow', () => {
  assert.deepEqual(slow(times([20000, 20000, 20000]), usual(10000)), []);
  assert.equal(slow(times([20001, 20001, 20001]), usual(10000)).length, 1);
  assert.deepEqual(slow(times([15000, 15000, 15000]), usual(3000)), []);
  assert.equal(slow(times([15001, 15001, 15001]), usual(3000)).length, 1);
});

test('it takes three recent times and ten earlier ones', () => {
  assert.deepEqual(slow(times([30000, 30000]), usual(3000)), []);
  assert.deepEqual(slow(times([30000, 30000, 30000]), usual(3000, {}, 9)), []);
});

test('only the past six hours count as recent', () => {
  const six = 6 * HOUR;
  assert.equal(slow(times([30000, 30000, 30000], { ago: six - 2 * MINUTE - 1 }), usual(3000)).length, 1);
  assert.deepEqual(slow(times([30000, 30000, 30000], { ago: six - 2 * MINUTE }), usual(3000)), []);
});

test('only the last ten recent times count, and the ones before them are part of the usual', () => {
  const fastAgain = [...times(Array(10).fill(3000)), ...times(Array(10).fill(30000), { ago: HOUR })];
  assert.deepEqual(slow(fastAgain, usual(3000)), []);
  const slowNow = [...times(Array(10).fill(30000)), ...times(Array(10).fill(3000), { ago: HOUR })];
  assert.deepEqual(slow(slowNow), [{ kind: 'start', region: 'bom1', recent_ms: 30000, usual_ms: 3000 }]);
});

test('the usual comes from the seven days before the recent times', () => {
  const old = usual(3000, { ago: 7 * DAY + HOUR });
  assert.deepEqual(slow(times([30000, 30000, 30000]), old), []);
  assert.deepEqual(slow(times([30000, 30000, 30000]), old, usual(20000)), []);
});

test('creates and starts, and regions, are compared with their own past', () => {
  assert.deepEqual(
    slow(
      times([30000, 30000, 30000], { kind: 'create' }),
      usual(20000, { kind: 'create' }),
      times([9000, 9000, 9000]),
      usual(3000),
      times([30000, 30000, 30000], { region: 'fra1' }),
      usual(3000, { region: 'fra1' }),
    ),
    [{ kind: 'start', region: 'fra1', recent_ms: 30000, usual_ms: 3000 }],
  );
});
