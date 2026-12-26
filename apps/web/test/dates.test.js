import { describe, expect, test } from 'vitest';
import { formatDate, formatDateTime, formatShortDay, timeAgo } from '../src/lib/dates.js';

const now = new Date(2026, 10, 22, 12, 0, 0).getTime();
const before = (minutes) => new Date(now - minutes * 60 * 1000);

describe('timeAgo', () => {
  test('says how long ago in the biggest unit that fits', () => {
    expect(timeAgo(before(0.5), now)).toBe('just now');
    expect(timeAgo(before(1), now)).toBe('1 minute ago');
    expect(timeAgo(before(59), now)).toBe('59 minutes ago');
    expect(timeAgo(before(60), now)).toBe('1 hour ago');
    expect(timeAgo(before(23 * 60), now)).toBe('23 hours ago');
  });

  test('counts calendar days, weeks, months and years', () => {
    expect(timeAgo(new Date(2026, 10, 21, 9), now)).toBe('yesterday');
    expect(timeAgo(new Date(2026, 10, 19, 12), now)).toBe('3 days ago');
    expect(timeAgo(new Date(2026, 10, 13, 12), now)).toBe('last week');
    expect(timeAgo(new Date(2026, 10, 1, 12), now)).toBe('3 weeks ago');
    expect(timeAgo(new Date(2026, 9, 10, 12), now)).toBe('last month');
    expect(timeAgo(new Date(2026, 4, 22, 12), now)).toBe('6 months ago');
    expect(timeAgo(new Date(2025, 10, 1, 12), now)).toBe('last year');
    expect(timeAgo(new Date(2023, 10, 1, 12), now)).toBe('3 years ago');
  });

  test('is empty without a date', () => {
    expect(timeAgo(null, now)).toBe('');
  });
});

describe('date formats', () => {
  test('show a dash, or the given text, without a date', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDateTime(undefined, 'Never')).toBe('Never');
  });

  test('include the year but never seconds', () => {
    const date = new Date(2026, 10, 22, 9, 5, 42);
    expect(formatDate(date)).toContain('2026');
    expect(formatDateTime(date)).toContain('2026');
    expect(formatDateTime(date)).not.toContain('42');
  });

  test('read a plain day in UTC so it never shifts by a day', () => {
    expect(formatShortDay('2026-11-22')).toContain('22');
  });
});
