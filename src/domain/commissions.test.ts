import { describe, expect, it } from 'vitest';
import { applyCommissionSchedule } from './commissions';
import type { Fill } from './types';

const base: Fill = {
  id: 'a',
  accountId: 'acc',
  source: 'motivewave-csv',
  externalId: '1',
  symbol: 'MNQZ6',
  root: 'MNQ',
  side: 'buy',
  qty: 3,
  price: 100,
  time: 0,
  commission: 0,
  commissionReported: false,
  fees: 0,
  seq: 0,
};

describe('applyCommissionSchedule', () => {
  it('applies the per-side rate times quantity', () => {
    const [f] = applyCommissionSchedule([base], { MNQ: 0.5, ES: 1.75 });
    expect(f!.commission).toBe(1.5);
  });

  it('matches roots case-insensitively and defaults to 0', () => {
    expect(applyCommissionSchedule([base], { mnq: 0.5 })[0]!.commission).toBe(1.5);
    expect(applyCommissionSchedule([base], {})[0]!.commission).toBe(0);
  });

  it('keeps reported commissions', () => {
    const reported = { ...base, commission: 2, commissionReported: true };
    expect(applyCommissionSchedule([reported], { MNQ: 0.5 })[0]!.commission).toBe(2);
  });
});
