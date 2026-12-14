import { describe, expect, it } from 'vitest';
import { isJournaled } from './journaled';

const base = { tradeId: 't', tags: [], updatedAt: 0 };

describe('isJournaled', () => {
  it('is false without an annotation or with only stop/risk', () => {
    expect(isJournaled(undefined)).toBe(false);
    expect(isJournaled(null)).toBe(false);
    expect(isJournaled({ ...base, initialStop: 10, riskAmount: 50 })).toBe(false);
    expect(isJournaled({ ...base, notes: '   ' })).toBe(false);
  });

  it('is true with any journal field', () => {
    expect(isJournaled({ ...base, setup: 'ORB' })).toBe(true);
    expect(isJournaled({ ...base, notes: 'x' })).toBe(true);
    expect(isJournaled({ ...base, tags: ['a'] })).toBe(true);
    expect(isJournaled({ ...base, rating: 3 })).toBe(true);
    expect(isJournaled({ ...base, rulesFollowed: false })).toBe(true);
  });
});
