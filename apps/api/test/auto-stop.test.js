import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stopReasonFor } from '../src/modules/spaces/auto-stop.service.js';
import { IDLE_LIMIT_MS, MAX_RUN_MS, SESSION_TIMEOUT_MS } from '../src/lib/run-limits.js';

const MINUTE = 60 * 1000;
const now = Date.parse('2026-12-17T12:00:00Z');
const startedMinutesAgo = (minutes) => new Date(now - minutes * MINUTE);
const activity = ({ inputMinutesAgo = 0, busyMinutesAgo = null }) => ({
  startedAt: 0,
  lastInput: now - inputMinutesAgo * MINUTE,
  lastBusy: busyMinutesAgo === null ? 0 : now - busyMinutesAgo * MINUTE,
});

test('spaces stop after 30 idle minutes and run for 8 hours at most', () => {
  assert.equal(IDLE_LIMIT_MS, 30 * MINUTE);
  assert.equal(MAX_RUN_MS, 8 * 60 * MINUTE);
  assert.ok(SESSION_TIMEOUT_MS > MAX_RUN_MS, "the sandbox's own timeout is only a backstop after the job's limit");
});

test('a space someone is using keeps running', () => {
  const reason = stopReasonFor({
    startedAt: startedMinutesAgo(120),
    sandboxRunning: true,
    activity: activity({ inputMinutesAgo: 3 }),
    now,
  });
  assert.equal(reason, null);
});

test('a space nobody has touched for 30 minutes stops as idle', () => {
  const reason = stopReasonFor({
    startedAt: startedMinutesAgo(120),
    sandboxRunning: true,
    activity: activity({ inputMinutesAgo: 30 }),
    now,
  });
  assert.equal(reason, 'idle');
});

test('heavy work like a render keeps an unattended space running', () => {
  const reason = stopReasonFor({
    startedAt: startedMinutesAgo(200),
    sandboxRunning: true,
    activity: activity({ inputMinutesAgo: 180, busyMinutesAgo: 1 }),
    now,
  });
  assert.equal(reason, null);
});

test('a space that was just started is not idle yet, even with old activity from its last run', () => {
  const reason = stopReasonFor({
    startedAt: startedMinutesAgo(10),
    sandboxRunning: true,
    activity: activity({ inputMinutesAgo: 600 }),
    now,
  });
  assert.equal(reason, null);
});

test('even a busy space stops at the 8-hour limit', () => {
  const reason = stopReasonFor({
    startedAt: startedMinutesAgo(8 * 60),
    sandboxRunning: true,
    activity: activity({ inputMinutesAgo: 0, busyMinutesAgo: 0 }),
    now,
  });
  assert.equal(reason, 'time-limit');
});

test('a space that cannot report activity only stops at the time limit', () => {
  assert.equal(stopReasonFor({ startedAt: startedMinutesAgo(120), sandboxRunning: true, activity: null, now }), null);
  assert.equal(
    stopReasonFor({ startedAt: startedMinutesAgo(8 * 60 + 1), sandboxRunning: true, activity: null, now }),
    'time-limit',
  );
});

test('a space whose machine already stopped is marked stopped', () => {
  assert.equal(
    stopReasonFor({ startedAt: startedMinutesAgo(5), sandboxRunning: false, activity: null, now }),
    'timed-out',
  );
});
