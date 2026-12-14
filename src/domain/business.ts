import { roundMoney } from './money';
import type { LedgerEntry } from './types';

export interface PropBusinessSummary {
  /** Total paid to prop firms (evaluations, activations, resets...), positive. */
  fees: number;
  /** Total received as payouts, positive. */
  payouts: number;
  /** payouts − fees. */
  net: number;
}

/** Money spent on and received from prop firms, across accounts. */
export function propBusinessSummary(ledger: readonly LedgerEntry[]): PropBusinessSummary {
  const fees = roundMoney(
    ledger.filter((e) => e.kind === 'fee').reduce((a, e) => a + Math.abs(e.amount), 0),
  );
  const payouts = roundMoney(
    ledger.filter((e) => e.kind === 'payout').reduce((a, e) => a + Math.abs(e.amount), 0),
  );
  return { fees, payouts, net: roundMoney(payouts - fees) };
}
