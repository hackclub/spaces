import { describe, expect, test } from 'vitest';
import { keepShown, warningsFrom } from '../src/lib/admin/helpers.js';

describe('keepShown', () => {
  test('drops selected spaces that are not shown', () => {
    expect([...keepShown(new Set([1, 2, 3]), [{ id: 3 }, { id: 4 }])]).toEqual([3]);
    expect([...keepShown(new Set([1, 2]), [])]).toEqual([]);
  });

  test('returns the same selection when all of it is shown', () => {
    const selected = new Set([1, 2]);
    expect(keepShown(selected, [{ id: 2 }, { id: 1 }, { id: 5 }])).toBe(selected);
  });
});

describe('warningsFrom', () => {
  const texts = (warnings) => warningsFrom(warnings).map(({ text }) => text);

  test('says nothing when nothing is wrong', () => {
    expect(warningsFrom({ failing: [], slow: [] })).toEqual([]);
  });

  test('puts regions where spaces do not start before slow ones', () => {
    const slow = [
      { kind: 'start', place: 'Mumbai', recent_ms: 18200, usual_ms: 3400 },
      { kind: 'create', place: 'Washington, D.C.', recent_ms: 48000, usual_ms: 12040 },
    ];
    expect(texts({ failing: [{ place: 'Sydney' }, { place: 'Washington, D.C.' }], slow })).toEqual([
      "Spaces aren't starting in Sydney.",
      "Spaces aren't starting in Washington, D.C.",
      'Starting VS Code spaces in Mumbai is slow: 18.2 s, usually 3.4 s.',
      'Creating VS Code spaces in Washington, D.C. is slow: 48.0 s, usually 12.0 s.',
    ]);
  });
});
