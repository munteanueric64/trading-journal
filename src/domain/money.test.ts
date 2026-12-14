import { describe, expect, it } from 'vitest';
import { roundMoney, sumMoney } from './money';

describe('roundMoney', () => {
  it('removes floating point artefacts', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
  });
  it('rounds half away from zero for positive values', () => {
    expect(roundMoney(1.005)).toBe(1.01);
  });
  it('handles negative values', () => {
    expect(roundMoney(-13.814)).toBe(-13.81);
  });
});

describe('sumMoney', () => {
  it('sums and rounds to cents', () => {
    expect(sumMoney([-4, -0.04, 0.05, 54, 16.1])).toBe(66.11);
  });
  it('returns 0 for an empty list', () => {
    expect(sumMoney([])).toBe(0);
  });
});
