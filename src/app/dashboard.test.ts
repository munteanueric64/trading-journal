import { describe, expect, it } from 'vitest';
import type { StoredTrade } from '../db/schema';
import { cumulative, dailyValues, filterTrades, tradeValue } from './dashboard';

const trade = (id: string, extra: Partial<StoredTrade>): StoredTrade =>
  ({
    id,
    accountId: 'a',
    symbol: 'MESZ6',
    root: 'MES',
    direction: 'long',
    status: 'closed',
    openTime: 0,
    closeTime: 1,
    tradingDay: '2026-12-01',
    netPnl: 10,
    executions: [],
    ...extra,
  }) as StoredTrade;

const trades = [
  trade('1', { netPnl: 50, tradingDay: '2026-12-01' }),
  trade('2', { netPnl: -20, tradingDay: '2026-12-01', accountId: 'b' }),
  trade('3', { netPnl: 30, tradingDay: '2026-12-03', root: 'MNQ' }),
  trade('4', { status: 'open', netPnl: null, tradingDay: '2026-12-04' }),
];
const r: Record<string, number> = { '1': 2, '3': -1 };
const rOf = (t: StoredTrade) => r[t.id];

describe('filterTrades', () => {
  const all = { range: { from: '', to: '' }, accountId: '', root: '', setup: '' };
  it('filters by range, account, root and setup', () => {
    const notes = new Map([['3', { tradeId: '3', tags: [], setup: 'ORB', updatedAt: 0 }]]);
    const ids = (f: Partial<typeof all>) =>
      filterTrades(trades, { ...all, ...f }, notes).map((t) => t.id);
    expect(ids({})).toEqual(['1', '2', '3', '4']);
    expect(ids({ range: { from: '2026-12-02', to: '2026-12-03' } })).toEqual(['3']);
    expect(ids({ accountId: 'b' })).toEqual(['2']);
    expect(ids({ root: 'MNQ' })).toEqual(['3']);
    expect(ids({ setup: 'ORB' })).toEqual(['3']);
  });
});

describe('tradeValue / dailyValues / cumulative', () => {
  it('uses net P&L in $ and R when known', () => {
    expect(trades.map((t) => tradeValue(t, '$', rOf))).toEqual([50, -20, 30, undefined]);
    expect(trades.map((t) => tradeValue(t, 'R', rOf))).toEqual([2, undefined, -1, undefined]);
  });

  it('totals per day and accumulates', () => {
    const usd = dailyValues(trades, '$', rOf);
    expect(usd.map((d) => [d.day, d.netPnl, d.trades, d.wins, d.losses])).toEqual([
      ['2026-12-01', 30, 2, 1, 1],
      ['2026-12-03', 30, 1, 1, 0],
    ]);
    expect(cumulative(usd)).toEqual([30, 60]);
    const inR = dailyValues(trades, 'R', rOf);
    expect(inR.map((d) => [d.day, d.netPnl, d.trades])).toEqual([
      ['2026-12-01', 2, 1],
      ['2026-12-03', -1, 1],
    ]);
    expect(cumulative(inR)).toEqual([2, 1]);
  });
});
