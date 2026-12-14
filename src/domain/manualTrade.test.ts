import { describe, expect, it } from 'vitest';
import {
  buildManualFills,
  estimateManualPnl,
  manualKeyOf,
  manualTradeFromFills,
  validateManualTrade,
  type ManualTradeInput,
} from './manualTrade';
import type { Fill } from './types';

const T0 = Date.parse('2026-12-14T15:30:00Z');
const long: ManualTradeInput = {
  symbol: ' mesz6 ',
  direction: 'long',
  qty: 2,
  entryTime: T0,
  entryPrice: 6000,
  exitTime: T0 + 600_000,
  exitPrice: 6004.25,
};

describe('validateManualTrade', () => {
  it('accepts a complete trade', () => {
    expect(validateManualTrade(long, true)).toEqual([]);
  });

  it('accepts an open trade (no exit)', () => {
    const { exitTime: _t, exitPrice: _p, ...open } = long;
    expect(validateManualTrade(open, false)).toEqual([]);
  });

  it('reports missing or inconsistent fields', () => {
    expect(validateManualTrade({ ...long, symbol: '', qty: 0 }, true)).toEqual([
      'Enter the symbol.',
      'Quantity must be greater than 0.',
    ]);
    expect(validateManualTrade({ ...long, exitTime: T0 - 1 }, true)).toEqual([
      'The exit must be after the entry.',
    ]);
    const { exitPrice: _p, ...noExitPrice } = long;
    expect(validateManualTrade(noExitPrice, true)).toEqual(['Enter the exit price.']);
    expect(validateManualTrade({ ...long, commission: -1 }, true)).toEqual([
      'Commission cannot be negative.',
    ]);
  });

  it('requires the platform profit when the instrument has no point value', () => {
    const cfd = { ...long, symbol: 'XAUUSD' };
    expect(validateManualTrade(cfd, false)).toEqual([
      'XAUUSD has no point value in Settings: enter the profit shown by the platform.',
    ]);
    expect(validateManualTrade({ ...cfd, profit: 12.5 }, false)).toEqual([]);
  });
});

describe('buildManualFills', () => {
  it('creates an entry and an exit fill with the root parsed from the symbol', () => {
    const fills = buildManualFills(long, 'k1', ['MES', 'ES']);
    expect(fills).toHaveLength(2);
    expect(fills[0]).toMatchObject({
      source: 'manual',
      externalId: 'manual:k1:open',
      symbol: 'MESZ6',
      root: 'MES',
      side: 'buy',
      qty: 2,
      price: 6000,
      time: T0,
      commissionReported: false,
      positionId: 'manual:k1',
    });
    expect(fills[1]).toMatchObject({ externalId: 'manual:k1:close', side: 'sell', price: 6004.25 });
    expect(fills[1]!.brokerProfit).toBeUndefined();
  });

  it('splits a given commission over both fills and keeps the platform profit', () => {
    const fills = buildManualFills(
      { ...long, symbol: 'EURUSD', direction: 'short', commission: 7.01, profit: -42 },
      'k2',
      ['MES'],
    );
    expect(fills.map((f) => [f.side, f.commission, f.commissionReported])).toEqual([
      ['sell', 3.51, true],
      ['buy', 3.5, true],
    ]);
    expect(fills[1]!.brokerProfit).toBe(-42);
    expect(fills[0]!.root).toBe('EURUSD');
  });

  it('builds a single fill for an open trade', () => {
    const { exitTime: _t, exitPrice: _p, ...open } = long;
    const fills = buildManualFills({ ...open, commission: 2 }, 'k3', ['MES']);
    expect(fills).toHaveLength(1);
    expect(fills[0]!.commission).toBe(2);
  });
});

describe('manualKeyOf / manualTradeFromFills', () => {
  it('reads the key from fill ids and external ids', () => {
    expect(manualKeyOf('acc|manual|manual:abc-1:open')).toBe('abc-1');
    expect(manualKeyOf('manual:abc-1:close')).toBe('abc-1');
    expect(manualKeyOf('acc|motivewave-csv|123')).toBeUndefined();
  });

  it('round-trips the input', () => {
    const input = { ...long, symbol: 'MESZ6', commission: 2.5, profit: 40 };
    const fills = buildManualFills(input, 'k', ['MES']).map(
      (f) => ({ ...f, id: f.externalId, accountId: 'a' }) as Fill,
    );
    expect(manualTradeFromFills(fills)).toEqual(input);
  });
});

describe('estimateManualPnl', () => {
  it('computes points and P&L from the point value and schedule', () => {
    // 4.25 points × 2 × $5 = 42.50; commission 0.5 × 2 × 2 = 2.
    expect(estimateManualPnl(long, 5, 0.5)).toEqual({
      points: 4.25,
      gross: 42.5,
      commission: 2,
      net: 40.5,
    });
    expect(estimateManualPnl({ ...long, direction: 'short' }, 5, 0)?.net).toBe(-42.5);
  });

  it('uses the platform profit when given', () => {
    expect(estimateManualPnl({ ...long, profit: 10, commission: 1 }, undefined, 0)).toEqual({
      gross: 10,
      commission: 1,
      net: 9,
    });
    expect(estimateManualPnl(long, undefined, 0)).toBeUndefined();
  });
});
