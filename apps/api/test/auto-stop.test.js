import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastActiveAt, stopReasonFor } from '../src/modules/spaces/auto-stop.service.js';
import { stopTimesFor } from '../src/modules/spaces/spaces.service.js';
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

test('a space that stops reporting its activity is stopped 45 minutes after its last sign of use', () => {
  const reasonFor = (startedAgo, reportedAgo) =>
    stopReasonFor({
      startedAt: startedMinutesAgo(startedAgo),
      sandboxRunning: true,
      activity: null,
      lastReportedAt: reportedAgo === null ? null : startedMinutesAgo(reportedAgo),
      now,
    });
  assert.equal(reasonFor(44, null), null);
  assert.equal(reasonFor(45, null), 'no-report');
  assert.equal(reasonFor(300, 44), null);
  assert.equal(reasonFor(300, 45), 'no-report');
  assert.equal(reasonFor(10, 600), null);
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

test('the last activity the job records is never before this run started', () => {
  assert.equal(
    lastActiveAt({ startedAt: startedMinutesAgo(10), activity: activity({ inputMinutesAgo: 600 }) }),
    now - 10 * MINUTE,
  );
  assert.equal(
    lastActiveAt({ startedAt: startedMinutesAgo(60), activity: activity({ inputMinutesAgo: 5, busyMinutesAgo: 2 }) }),
    now - 2 * MINUTE,
  );
  assert.equal(lastActiveAt({ startedAt: startedMinutesAgo(60), activity: null }), null);
});

test('the dashboard gets when a running space will stop by itself', () => {
  const startedAt = new Date(now - 60 * MINUTE).toISOString();
  assert.deepEqual(stopTimesFor({ running: true, started_at: startedAt, last_active_at: null }), {
    idle_stop_at: null,
    limit_stop_at: new Date(now - 60 * MINUTE + MAX_RUN_MS).toISOString(),
  });
  const lastActive = new Date(now - 5 * MINUTE).toISOString();
  assert.equal(
    stopTimesFor({ running: true, started_at: startedAt, last_active_at: lastActive }).idle_stop_at,
    new Date(now - 5 * MINUTE + IDLE_LIMIT_MS).toISOString(),
  );
  assert.deepEqual(stopTimesFor({ running: false, started_at: startedAt, last_active_at: lastActive }), {
    idle_stop_at: null,
    limit_stop_at: null,
  });
});
