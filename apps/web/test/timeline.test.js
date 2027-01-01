import { afterEach, describe, expect, test, vi } from 'vitest';
import { actionLabel, describeAction } from '../src/lib/admin/admin-actions.js';
import { Timeline } from '../src/lib/admin/timeline.svelte.js';
import { byDay, formatDuration, stopText } from '../src/lib/admin/timeline-words.js';

const entries = (...ids) => ids.map((id) => ({ key: `run-${id}` }));
const ids = (timeline) => timeline.entries?.map(({ key }) => Number(key.split('-')[1]));

const server = () => {
  const asked = [];
  const timeline = new Timeline((query) => new Promise((resolve, reject) => asked.push({ query, resolve, reject })));
  const answer = async (index, data, next = null) => {
    asked[index].resolve({ data, next_cursor: next });
    await new Promise((resolve) => setTimeout(resolve));
  };
  const fail = async (index, message) => {
    asked[index].reject(new Error(message));
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { asked, timeline, answer, fail };
};

describe('Timeline', () => {
  test('loads a page in the time zone of the viewer, then more', async () => {
    const { asked, timeline, answer } = server();
    timeline.load();
    expect(timeline.busy).toBe('first');
    expect(asked[0].query).toEqual({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    await answer(0, entries(9, 8), 'after-8');
    timeline.more();
    timeline.more();
    expect(asked).toHaveLength(2);
    expect(asked[1].query.cursor).toBe('after-8');
    await answer(1, entries(8, 7));
    expect(ids(timeline)).toEqual([9, 8, 7]);
    expect([timeline.next, timeline.busy]).toEqual([null, '']);
    timeline.more();
    expect(asked).toHaveLength(2);
  });

  test('loading it again adds what is new and keeps the pages below', async () => {
    const { timeline, answer } = server();
    timeline.load();
    await answer(0, entries(9, 8), 'after-8');
    timeline.more();
    await answer(1, entries(7, 6), 'after-6');
    timeline.load();
    expect(ids(timeline)).toEqual([9, 8, 7, 6]);
    await answer(2, entries(10, 9), 'after-9');
    expect(ids(timeline)).toEqual([10, 9, 8, 7, 6]);
    expect(timeline.next).toBe('after-6');

    timeline.load();
    await answer(3, entries(20, 19), 'after-19');
    expect(ids(timeline)).toEqual([20, 19]);
    expect(timeline.next).toBe('after-19');
  });

  test('a late answer does not replace a newer one, and an error keeps what is there', async () => {
    const { timeline, answer, fail } = server();
    timeline.load();
    timeline.load();
    await answer(1, entries(3, 2), 'after-2');
    await answer(0, entries(1));
    expect(ids(timeline)).toEqual([3, 2]);

    timeline.more();
    await fail(2, 'The network is down.');
    expect([timeline.error, timeline.busy, ids(timeline)]).toEqual(['The network is down.', '', [3, 2]]);
    timeline.more();
    expect(timeline.error).toBe('');
    await answer(3, entries(1));
    expect(ids(timeline)).toEqual([3, 2, 1]);
  });
});

describe('the words of the timeline', () => {
  afterEach(() => vi.unstubAllEnvs());

  test('how long something took', () => {
    const minutes = (count) => formatDuration(count * 60_000);
    expect([0, 0.4, 1, 59.6, 60, 61, 130, 1500].map(minutes)).toEqual([
      'less than a minute',
      'less than a minute',
      '1 min',
      '1 h',
      '1 h',
      '1 h 1 min',
      '2 h 10 min',
      '25 h',
    ]);
  });

  test('why a run stopped', () => {
    expect(stopText('idle')).toBe('Stopped because nobody was using it');
    expect(stopText('something-new')).toBe('something-new');
    expect(stopText(null)).toBe('');
  });

  test('entries are grouped by the day of the viewer', () => {
    vi.stubEnv('TZ', 'America/New_York');
    const at = (value) => ({ at: value });
    const days = byDay([at('2026-12-02T05:00:00Z'), at('2026-12-02T04:59:59Z'), at('2026-12-01T05:00:00Z')]);
    expect(days.map(({ entries: list }) => list.length)).toEqual([1, 2]);
  });
});

describe('the words for admin actions', () => {
  const lock = { action: 'space.lock', details: { type: 'godot', name: 'maze', was_running: true } };

  test('the log names the space, and the timeline leaves it out because it is already there', () => {
    expect(actionLabel('space.lock')).toBe('Locked space');
    expect(describeAction(lock)).toBe('godot · maze, was running');
    expect(describeAction(lock, { spaceShown: true })).toBe('was running');
    const check = { action: 'space.usage_check', details: { type: 'godot', name: 'maze', space_id: 4, runs: 2 } };
    expect(describeAction(check)).toBe('godot · maze, #4, 2 runs');
    expect(describeAction(check, { spaceShown: true })).toBe('2 runs');
  });

  test('notes say whose note was deleted, and never what was in it', () => {
    expect(actionLabel('user.note_add')).toBe('Added a note');
    expect(describeAction({ action: 'user.note_add', details: null })).toBe('');
    expect(describeAction({ action: 'user.note_delete', details: { author: 'grace' } })).toBe('written by grace');
  });

  test('an action without words of its own shows its name and details', () => {
    expect(actionLabel('space.new_thing')).toBe('space.new_thing');
    expect(describeAction({ action: 'space.new_thing', details: { was_running: true, count: 2 } })).toBe(
      'was running: yes, count: 2',
    );
  });
});
