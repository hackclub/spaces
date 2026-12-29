import { describe, expect, test } from 'vitest';
import { keepShown } from '../src/lib/admin/helpers.js';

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
