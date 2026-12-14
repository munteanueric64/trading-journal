import type { NewAccount } from '../db/repository';
import { roundMoney } from '../domain/money';
import type { BalanceSummary } from '../domain/balance';
import type { Account, CommissionSchedule } from '../domain/types';
import type { ParsedAccount } from '../importers/types';

/** Default MT5 server timezone: UTC+2 in winter / UTC+3 in summer (EU DST), common for MT5 brokers. */
export const DEFAULT_MT5_TIMEZONE = 'Europe/Athens';

export function matchAccount(
  accounts: readonly Account[],
  externalAccountId: string,
): Account | undefined {
  return accounts.find((a) => !a.archived && a.externalIds.includes(externalAccountId));
}

/** Instrument roots traded in a parsed file, sorted. */
export function rootsIn(parsed: ParsedAccount): string[] {
  return [...new Set(parsed.fills.map((f) => f.root))].sort();
}

/** Builds a new journal account from the hints found in an import file. */
export function accountFromHints(
  parsed: ParsedAccount,
  overrides: Partial<NewAccount> = {},
): NewAccount {
  const { hints } = parsed;
  const isMt5 = hints.platform === 'mt5';
  const commissions: CommissionSchedule = {};
  if (parsed.fills.some((f) => !f.commissionReported))
    for (const root of rootsIn(parsed)) commissions[root] = 0;

  const account: NewAccount = {
    name:
      [hints.firm, parsed.externalAccountId].filter(Boolean).join(' ') || parsed.externalAccountId,
    platform: hints.platform,
    kind: 'prop-evaluation',
    status: 'active',
    currency: hints.currency ?? 'USD',
    startingBalance: hints.startingBalance ?? 0,
    pairing: hints.pairing ?? 'fifo-flat',
    externalIds: [parsed.externalAccountId],
    commissions,
    tradingDay: isMt5 ? 'calendar' : 'cme',
  };
  if (hints.firm) account.firm = hints.firm;
  if (isMt5) account.sourceTimezone = DEFAULT_MT5_TIMEZONE;
  return { ...account, ...overrides };
}

export interface Reconciliation {
  label: string;
  reported: number;
  computed: number;
  difference: number;
  ok: boolean;
}

/** Compares figures printed by the source (e.g. MT5 Results) with what the journal computed. */
export function reconcile(
  reported: ParsedAccount['reported'],
  summary: BalanceSummary,
  closedTrades: number,
  tolerance = 0.05,
): Reconciliation[] {
  const rows: Reconciliation[] = [];
  const add = (label: string, r: number | undefined, c: number, tol = tolerance) => {
    if (r === undefined) return;
    const difference = roundMoney(c - r);
    rows.push({ label, reported: r, computed: c, difference, ok: Math.abs(difference) <= tol });
  };
  add('Net profit', reported?.netProfit, summary.tradingPnl);
  add('Balance', reported?.balance, summary.balance);
  add('Trades', reported?.totalTrades, closedTrades, 0);
  return rows;
}
