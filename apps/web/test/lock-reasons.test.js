import { describe, expect, it } from 'vitest';
import { asOneLine, LOCK_REASONS, wroteTheirOwn } from '../src/lib/admin/lock-reasons.js';

const REASON_LIMIT = 1000;

describe('ready-made lock reasons', () => {
  it('says exactly what the owner should read', () => {
    expect(LOCK_REASONS.map(({ text }) => text)).toEqual([
      "This space was using its machine for crypto mining, which isn't allowed on Spaces.",
      'This space was sending a lot of traffic to other computers.',
      "This space was hosting something that isn't allowed on Spaces.",
      "We're checking something in this space, and we'll unlock it when we're done.",
    ]);
  });

  it('fits the longest reason a lock takes, already on one line', () => {
    for (const { text } of LOCK_REASONS) {
      expect(text.length).toBeLessThanOrEqual(REASON_LIMIT);
      expect(asOneLine(text)).toBe(text);
    }
  });

  it('tells a ready-made reason from words someone typed', () => {
    expect(wroteTheirOwn('')).toBe(false);
    expect(wroteTheirOwn('  \n')).toBe(false);
    for (const { text } of LOCK_REASONS) {
      expect(wroteTheirOwn(text)).toBe(false);
      expect(wroteTheirOwn(` ${text} `)).toBe(false);
      expect(wroteTheirOwn(`${text} It ran all night.`)).toBe(true);
    }
    expect(wroteTheirOwn('Report 12')).toBe(true);
  });

  it('puts a reason typed over several lines on one', () => {
    expect(asOneLine('  Report 12.\n\n  Ask in #spaces. \r\n')).toBe('Report 12. Ask in #spaces.');
  });
});
