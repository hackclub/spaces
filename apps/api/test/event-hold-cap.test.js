import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOLD_MINUTES, holdCap } from '../src/modules/events/holds.repo.js';

test('held spots expire after 10 minutes', () => {
  assert.equal(HOLD_MINUTES, 10);
});

test('held spots can take at most a quarter of an event, and at least 2', () => {
  assert.equal(holdCap(100), 25);
  assert.equal(holdCap(10), 2);
  assert.equal(holdCap(3), 2);
  assert.equal(holdCap(41), 10);
});
