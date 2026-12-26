import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createActivityTracker } from '../../space-runtime/shared/idle.mjs';

const MINUTE = 60 * 1000;

const setup = ({ cores = 4 } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-activity-'));
  const file = path.join(dir, 'activity.json');
  const clock = { now: Date.parse('2026-12-17T12:00:00Z') };
  const cpu = { idle: 0, total: 0 };
  const tracker = createActivityTracker({
    file,
    idleLimitMs: 30 * MINUTE,
    maxRunMs: 8 * 60 * MINUTE,
    cores,
    cpuTimes: () => ({ ...cpu }),
    sampleEveryMs: 0,
    now: () => clock.now,
  });
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const useCpu = (busyCores) => {
    cpu.total += cores * 100;
    cpu.idle += (cores - busyCores) * 100;
  };
  return { tracker, read, clock, useCpu };
};

test('the tracker writes when it started, so the API can read activity right away', () => {
  const { read, clock } = setup();
  assert.deepEqual(read(), { startedAt: clock.now, lastInput: clock.now, lastBusy: 0, ping: null, updateReady: false });
});

test('a ready app update is saved and shown in the status', () => {
  const { tracker, read } = setup();
  tracker.setUpdateReady(true);
  assert.equal(read().updateReady, true);
  assert.equal(tracker.status().updateReady, true);
  tracker.setUpdateReady(false);
  assert.equal(read().updateReady, false);
});

test('the tracker saves the median ping reported over the last 5 minutes', () => {
  const { tracker, read, clock } = setup();
  for (const ms of [100, 300, 200, 'slow', -5, 0, 120000]) tracker.recordPing(ms);
  tracker.sampleCpu();
  assert.deepEqual(read().ping, { ms: 200, at: clock.now, count: 3 });

  clock.now += 6 * MINUTE;
  tracker.recordPing(80);
  tracker.sampleCpu();
  assert.deepEqual(read().ping, { ms: 80, at: clock.now, count: 1 });
});

test('input moves the idle stop back by the idle limit', () => {
  const { tracker, read, clock } = setup();
  clock.now += 20 * MINUTE;
  tracker.markInput();
  assert.equal(read().lastInput, clock.now);
  assert.equal(tracker.status().idleStopAt, clock.now + 30 * MINUTE);
  assert.equal(tracker.status().limitStopAt, Date.parse('2026-12-17T20:00:00Z'));
});

test('a full core of work counts as activity, a quiet machine does not', () => {
  const { tracker, read, clock, useCpu } = setup();
  clock.now += 10 * MINUTE;
  useCpu(0.3);
  tracker.sampleCpu();
  assert.equal(read().lastBusy, 0);

  clock.now += 10 * MINUTE;
  useCpu(3.5);
  tracker.sampleCpu();
  assert.equal(read().lastBusy, clock.now);
  assert.equal(tracker.status().idleStopAt, clock.now + 30 * MINUTE);
});
