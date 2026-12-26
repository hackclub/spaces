import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useTestEnvironment } from './support/environment.js';

useTestEnvironment();

const { bucketize, typeFromHeartbeats } = await import('../src/modules/hackatime/activity.service.js');

const HOUR = 60 * 60;
const at = (hours, seconds = 0) => 1_800_000_000 + hours * HOUR + seconds - (1_800_000_000 % HOUR);

test('heartbeats are grouped by hour, counting at most two minutes between two of them', () => {
  const buckets = bucketize([at(0, 10), at(0, 40), at(0, 1000), at(1, 5)]);
  assert.deepEqual([...buckets.keys()], [at(0) * 1000, at(1) * 1000]);
  assert.deepEqual(buckets.get(at(0) * 1000), {
    seconds: 30 + 120,
    heartbeats: 3,
    first: at(0, 10),
    last: at(0, 1000),
  });
  assert.equal(buckets.get(at(1) * 1000).seconds, 120);
});

test('millisecond timestamps count the same as seconds, and junk is dropped', () => {
  const inSeconds = bucketize([at(0, 0), at(0, 60)]);
  const inMilliseconds = bucketize([at(0, 0) * 1000, at(0, 60) * 1000, Number.NaN]);
  assert.deepEqual([...inMilliseconds], [...inSeconds]);
});

test('the space type is read from the editor that sent most heartbeats', () => {
  assert.equal(typeFromHeartbeats([{ editor: 'Godot' }, { editor: 'vscode' }, { editor: 'godot' }]), 'godot');
  assert.equal(typeFromHeartbeats([{ user_agent: 'wakatime/v1 cupid' }]), 'love2d');
  assert.equal(
    typeFromHeartbeats([{ user_agent: 'wakatime/v2 (linux) intellijidea/2026.3.2 intellijidea-wakatime/16.1.2' }]),
    'intellij',
  );
  assert.equal(typeFromHeartbeats([]), 'code-server');
});
