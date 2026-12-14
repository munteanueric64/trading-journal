import { roundMoney } from './money';
import type { Trade } from './pairing';
import type { Account, LedgerEntry } from './types';

export interface BalanceSummary {
  startingBalance: number;
  /** Net P&L of all trades (realized part of open trades included). */
  tradingPnl: number;
  commissions: number;
  /** Ledger movements that affect the balance (deposits, withdrawals, payouts, adjustments). */
  ledgerTotal: number;
  balance: number;
  /** Latest balance check entered by the user, compared with the computed balance at that time. */
  lastCheck?: { time: number; actual: number; computed: number; difference: number };
  /** Trades whose P&L could not be computed (unknown instrument). */
  tradesWithoutPnl: number;
}

/** Computes the account balance from its starting balance, trades and ledger. */
export function computeBalance(
  account: Pick<Account, 'startingBalance'>,
  trades: readonly Trade[],
  ledger: readonly LedgerEntry[],
): BalanceSummary {
  const moving = ledger.filter((e) => e.affectsBalance && e.kind !== 'balance-check');
  const balanceAt = (time: number) =>
    account.startingBalance +
    trades.reduce(
      (a, t) => a + (t.netPnl !== null && (t.closeTime ?? Infinity) <= time ? t.netPnl : 0),
      0,
    ) +
    moving.reduce((a, e) => a + (e.time <= time ? e.amount : 0), 0);

  const tradingPnl = roundMoney(trades.reduce((a, t) => a + (t.netPnl ?? 0), 0));
  const ledgerTotal = roundMoney(moving.reduce((a, e) => a + e.amount, 0));
  const summary: BalanceSummary = {
    startingBalance: account.startingBalance,
    tradingPnl,
    commissions: roundMoney(trades.reduce((a, t) => a + t.commissions + t.fees, 0)),
    ledgerTotal,
    balance: roundMoney(account.startingBalance + tradingPnl + ledgerTotal),
    tradesWithoutPnl: trades.filter((t) => t.netPnl === null).length,
  };

  const checks = ledger.filter((e) => e.kind === 'balance-check').sort((a, b) => b.time - a.time);
  const last = checks[0];
  if (last) {
    const computed = roundMoney(balanceAt(last.time));
    summary.lastCheck = {
      time: last.time,
      actual: last.amount,
      computed,
      difference: roundMoney(last.amount - computed),
    };
  }
  return summary;
}
