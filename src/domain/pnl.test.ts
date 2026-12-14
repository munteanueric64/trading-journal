import { describe, expect, it } from 'vitest';
import { grossPnl, pointsMoved, rMultiple, riskFromStop, toTicks } from './pnl';

describe('pnl helpers', () => {
  it('computes points for long and short', () => {
    expect(pointsMoved('long', 7589.25, 7589.75)).toBe(0.5);
    expect(pointsMoved('short', 29541.75, 29528.75)).toBe(13);
  });

  it('computes gross P&L in currency (ES long +0.5 pt = 25 USD)', () => {
    expect(grossPnl('long', 7589.25, 7589.75, 1, 50)).toBe(25);
  });

  it('computes gross P&L for a short MNQ trade', () => {
    expect(grossPnl('short', 29541.75, 29528.75, 1, 2)).toBe(26);
  });

  it('converts points to ticks without float noise', () => {
    expect(toTicks(0.75, 0.25)).toBe(3);
    expect(toTicks(0.3, 0.1)).toBe(3);
  });

  it('computes risk from stop and R-multiple', () => {
    const risk = riskFromStop('long', 7258, 7256, 2, 5);
    expect(risk).toBe(20);
    expect(rMultiple(40, risk)).toBe(2);
  });

  it('returns undefined risk when the stop is on the wrong side or at entry', () => {
    expect(riskFromStop('long', 100, 100, 1, 1)).toBeUndefined();
    expect(riskFromStop('short', 100, 99, 1, 1)).toBeUndefined();
    expect(rMultiple(10, undefined)).toBeUndefined();
    expect(rMultiple(10, 0)).toBeUndefined();
  });
});
