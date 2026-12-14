import { describe, expect, it } from 'vitest';
import type { Trade } from './pairing';
import { tradeStats } from './stats';

let n = 0;
const t = (netPnl: number | null, extra: Partial<Trade> = {}): Trade => {
  n += 1;
  return {
    id: `t${n}`,
    accountId: 'a',
    symbol: 'EURUSD',
    root: 'EURUSD',
    direction: 'long',
    status: 'closed',
    openTime: n * 10,
    closeTime: n * 10 + 5,
    entryQty: 1,
    exitQty: 1,
    maxPosition: 1,
    avgEntry: 1,
    points: 0,
    grossPnl: netPnl,
    commissions: 0,
    fees: 0,
    swap: 0,
    netPnl,
    brokerPnl: true,
    executions: [],
    ...extra,
  };
};

describe('tradeStats', () => {
  it('computes the core figures', () => {
    const s = tradeStats([t(100), t(-50), t(0), t(30), t(-20)]);
    expect(s).toMatchObject({
      trades: 5,
      wins: 2,
      losses: 2,
      breakeven: 1,
      winRate: 0.5,
      netPnl: 60,
      grossProfit: 130,
      grossLoss: -70,
      avgWin: 65,
      avgLoss: -35,
      expectancy: 12,
      largestWin: 100,
      largestLoss: -50,
    });
    expect(s.profitFactor).toBeCloseTo(130 / 70, 10);
  });

  it('computes the equity curve and max drawdown in close-time order', () => {
    const s = tradeStats([
      t(-30, { closeTime: 40 }),
      t(100, { closeTime: 10 }),
      t(-50, { closeTime: 20 }),
      t(20, { closeTime: 30 }),
    ]);
    expect(s.equity.map((p) => p.equity)).toEqual([100, 50, 70, 40]);
    expect(s.equity.map((p) => p.drawdown)).toEqual([0, -50, -30, -60]);
    expect(s.maxDrawdown).toBe(-60);
  });

  it('counts drawdown from zero when the first trades lose', () => {
    expect(tradeStats([t(-10), t(-15), t(30)]).maxDrawdown).toBe(-25);
  });

  it('ignores open trades and trades without P&L', () => {
    const s = tradeStats([t(10), t(5, { status: 'open' }), t(null)]);
    expect(s.trades).toBe(1);
  });

  it('handles no trades and no losses', () => {
    expect(tradeStats([])).toMatchObject({
      trades: 0,
      winRate: 0,
      profitFactor: 0,
      expectancy: 0,
      maxDrawdown: 0,
    });
    expect(tradeStats([t(10)]).profitFactor).toBe(Infinity);
  });

  it('reproduces the figures of the synthetic MT5 sample report', () => {
    // net results per position of samples/mt5 (profit + commission + swap)
    const s = tradeStats([48, -27, 4.65, -1.1, 4.46, 88.8, -14.52].map((v) => t(v)));
    expect(s.netPnl).toBe(103.29);
    expect(s.grossProfit).toBe(145.91);
    expect(s.grossLoss).toBe(-42.62);
    expect(s.profitFactor).toBeCloseTo(3.42351, 5);
  });
});
