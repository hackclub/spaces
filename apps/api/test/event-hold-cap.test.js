import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOLD_MINUTES, holdCap } from '../src/modules/events/holds.repo.js';

test('held spots expire after 10 minutes', () => {
  assert.equal(HOLD_MINUTES, 10);
});

test('at most a quarter of an event can be held at once, and at least 1', () => {
  assert.equal(holdCap(100), 25);
  assert.equal(holdCap(10), 2);
  assert.equal(holdCap(3), 1);
  assert.equal(holdCap(2), 1);
  assert.equal(holdCap(41), 10);
});
