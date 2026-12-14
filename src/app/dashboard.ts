import { dailySummaries, type DaySummary } from '../domain/daily';
import type { TradeAnnotation } from '../domain/types';
import type { StoredTrade } from '../db/schema';
import { inRange, type DayRange } from './dateRange';

/** Unit of the dashboard figures: account currency or R-multiples. */
export type Unit = '$' | 'R';

export interface DashboardFilters {
  range: DayRange;
  /** Empty = all. */
  accountId: string;
  root: string;
  setup: string;
}

/** Trades matching the dashboard filters (trading day, account, instrument root, setup). */
export function filterTrades(
  trades: readonly StoredTrade[],
  filters: DashboardFilters,
  annotations: ReadonlyMap<string, TradeAnnotation>,
): StoredTrade[] {
  return trades.filter(
    (t) =>
      inRange(t.tradingDay, filters.range) &&
      (!filters.accountId || t.accountId === filters.accountId) &&
      (!filters.root || t.root === filters.root) &&
      (!filters.setup || annotations.get(t.id)?.setup === filters.setup),
  );
}

/**
 * Value of a closed trade in the chosen unit: net P&L, or its R-multiple. Undefined for open
 * trades, unknown P&L, or (in R) trades without a known risk.
 */
export function tradeValue(
  trade: StoredTrade,
  unit: Unit,
  rOf: (t: StoredTrade) => number | undefined,
): number | undefined {
  if (trade.status !== 'closed' || trade.netPnl === null) return undefined;
  return unit === '$' ? trade.netPnl : rOf(trade);
}

/** Per trading day totals in the chosen unit (days without a valued trade are left out). */
export function dailyValues(
  trades: readonly StoredTrade[],
  unit: Unit,
  rOf: (t: StoredTrade) => number | undefined,
): DaySummary[] {
  return dailySummaries(
    trades.flatMap((t) => {
      const value = tradeValue(t, unit, rOf);
      return value === undefined
        ? []
        : [{ status: 'closed' as const, netPnl: value, tradingDay: t.tradingDay }];
    }),
  );
}

/** Running total of daily values: one point per day, as in a cumulative P&L chart. */
export function cumulative(days: readonly DaySummary[]): number[] {
  let total = 0;
  return days.map((d) => (total = Math.round((total + d.netPnl) * 100) / 100));
}
