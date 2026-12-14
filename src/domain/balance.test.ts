import { describe, expect, it } from 'vitest';
import { computeBalance } from './balance';
import type { Trade } from './pairing';
import type { LedgerEntry } from './types';

const trade = (netPnl: number | null, closeTime: number, commissions = 0): Trade => ({
  id: `t${closeTime}`,
  accountId: 'a',
  symbol: 'MESZ6',
  root: 'MES',
  direction: 'long',
  status: 'closed',
  openTime: closeTime - 1,
  closeTime,
  entryQty: 1,
  exitQty: 1,
  maxPosition: 1,
  avgEntry: 1,
  points: 0,
  grossPnl: netPnl === null ? null : netPnl + commissions,
  commissions,
  fees: 0,
  swap: 0,
  netPnl,
  brokerPnl: false,
  executions: [],
});

const entry = (
  kind: LedgerEntry['kind'],
  amount: number,
  time: number,
  affectsBalance = true,
): LedgerEntry => ({
  id: `${kind}${time}`,
  accountId: 'a',
  time,
  kind,
  amount,
  affectsBalance,
});

describe('computeBalance', () => {
  it('adds net trading P&L and ledger movements to the starting balance', () => {
    const s = computeBalance(
      { startingBalance: 25000 },
      [trade(100, 10, 1), trade(-40.5, 20, 1)],
      [entry('payout', -50, 30), entry('fee', -150, 5, false)],
    );
    expect(s).toMatchObject({
      tradingPnl: 59.5,
      commissions: 2,
      ledgerTotal: -50,
      balance: 25009.5,
      tradesWithoutPnl: 0,
    });
  });

  it('reconciles against the latest balance check at its time', () => {
    const s = computeBalance(
      { startingBalance: 25000 },
      [trade(100, 10), trade(50, 40)],
      [entry('balance-check', 25099.98, 20), entry('balance-check', 24000, 5)],
    );
    expect(s.balance).toBe(25150);
    expect(s.lastCheck).toEqual({ time: 20, actual: 25099.98, computed: 25100, difference: -0.02 });
  });

  it('counts trades without P&L separately', () => {
    const s = computeBalance({ startingBalance: 0 }, [trade(null, 10)], []);
    expect(s).toMatchObject({ balance: 0, tradesWithoutPnl: 1 });
  });
});
