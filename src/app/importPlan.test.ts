import { describe, expect, it } from 'vitest';
import type { BalanceSummary } from '../domain/balance';
import { propBusinessSummary } from '../domain/business';
import type { Account, LedgerEntry } from '../domain/types';
import type { ParsedAccount } from '../importers/types';
import {
  DEFAULT_MT5_TIMEZONE,
  accountFromHints,
  matchAccount,
  reconcile,
  rootsIn,
} from './importPlan';

const parsed = (extra: Partial<ParsedAccount> = {}): ParsedAccount => ({
  externalAccountId: 'EXT-1',
  fills: [
    {
      source: 'motivewave-csv',
      externalId: '1',
      symbol: 'MNQZ6',
      root: 'MNQ',
      side: 'buy',
      qty: 1,
      price: 1,
      time: 0,
      commission: 0,
      commissionReported: false,
      fees: 0,
      seq: 0,
    },
    {
      source: 'motivewave-csv',
      externalId: '2',
      symbol: 'MESZ6',
      root: 'MES',
      side: 'buy',
      qty: 1,
      price: 1,
      time: 0,
      commission: 0,
      commissionReported: false,
      fees: 0,
      seq: 1,
    },
  ],
  ledger: [],
  hints: { platform: 'motivewave', currency: 'USD', pairing: 'fifo-flat' },
  ...extra,
});

describe('matchAccount', () => {
  const accounts = [
    { id: 'a', externalIds: ['X'], archived: true },
    { id: 'b', externalIds: ['X', 'Y'] },
  ] as Account[];
  it('matches by external id and ignores archived accounts', () => {
    expect(matchAccount(accounts, 'X')?.id).toBe('b');
    expect(matchAccount(accounts, 'Z')).toBeUndefined();
  });
});

describe('accountFromHints', () => {
  it('prepares a futures account with a commission row per traded root', () => {
    const p = parsed();
    expect(rootsIn(p)).toEqual(['MES', 'MNQ']);
    expect(accountFromHints(p)).toEqual({
      name: 'EXT-1',
      platform: 'motivewave',
      kind: 'prop-evaluation',
      status: 'active',
      currency: 'USD',
      startingBalance: 0,
      pairing: 'fifo-flat',
      externalIds: ['EXT-1'],
      commissions: { MES: 0, MNQ: 0 },
      tradingDay: 'cme',
    });
  });

  it('prepares an MT5 account with starting balance, firm and server timezone', () => {
    const p = parsed({
      fills: [],
      hints: {
        platform: 'mt5',
        currency: 'USD',
        pairing: 'position-id',
        startingBalance: 5000,
        firm: 'Example Broker Ltd',
      },
    });
    expect(accountFromHints(p, { name: 'My 5K' })).toMatchObject({
      name: 'My 5K',
      firm: 'Example Broker Ltd',
      startingBalance: 5000,
      pairing: 'position-id',
      commissions: {},
      tradingDay: 'calendar',
      sourceTimezone: DEFAULT_MT5_TIMEZONE,
    });
  });
});

describe('reconcile', () => {
  const summary = { tradingPnl: 182.69, balance: 5182.7 } as BalanceSummary;
  it('compares reported and computed figures with a tolerance', () => {
    expect(
      reconcile({ netProfit: 182.69, balance: 5182.69, totalTrades: 34 }, summary, 33),
    ).toEqual([
      { label: 'Net profit', reported: 182.69, computed: 182.69, difference: 0, ok: true },
      { label: 'Balance', reported: 5182.69, computed: 5182.7, difference: 0.01, ok: true },
      { label: 'Trades', reported: 34, computed: 33, difference: -1, ok: false },
    ]);
  });
  it('returns nothing when the source reports nothing', () => {
    expect(reconcile(undefined, summary, 1)).toEqual([]);
  });
});

describe('propBusinessSummary', () => {
  const e = (kind: LedgerEntry['kind'], amount: number): LedgerEntry => ({
    id: kind + amount,
    accountId: 'a',
    time: 0,
    kind,
    amount,
    affectsBalance: kind === 'payout',
  });
  it('sums fees and payouts regardless of sign', () => {
    expect(
      propBusinessSummary([e('fee', -150), e('fee', 99), e('payout', -500), e('deposit', 1000)]),
    ).toEqual({ fees: 249, payouts: 500, net: 251 });
  });
});
