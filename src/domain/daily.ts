import { roundMoney } from './money';
import type { Trade } from './pairing';

/** A trade with its trading day (`YYYY-MM-DD`), as stored. */
export type DayTrade = Pick<Trade, 'status' | 'netPnl'> & { tradingDay: string };

export interface DaySummary {
  /** Trading day `YYYY-MM-DD`. */
  day: string;
  netPnl: number;
  trades: number;
  wins: number;
  losses: number;
}

/**
 * Net P&L and trade counts per trading day, oldest first. Only closed trades with a known
 * P&L count; a day appears only when it has at least one of them.
 */
export function dailySummaries(trades: readonly DayTrade[]): DaySummary[] {
  const byDay = new Map<string, DaySummary>();
  for (const t of trades) {
    if (t.status !== 'closed' || t.netPnl === null) continue;
    let d = byDay.get(t.tradingDay);
    if (!d) {
      d = { day: t.tradingDay, netPnl: 0, trades: 0, wins: 0, losses: 0 };
      byDay.set(t.tradingDay, d);
    }
    d.netPnl = roundMoney(d.netPnl + t.netPnl);
    d.trades += 1;
    if (t.netPnl > 0) d.wins += 1;
    else if (t.netPnl < 0) d.losses += 1;
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

export interface DayStats {
  days: number;
  greenDays: number;
  redDays: number;
  /** Share of days with positive net P&L among days that were not flat. */
  greenRate: number;
  bestDay?: DaySummary;
  worstDay?: DaySummary;
  avgDay: number;
}

export function dayStats(days: readonly DaySummary[]): DayStats {
  const green = days.filter((d) => d.netPnl > 0);
  const red = days.filter((d) => d.netPnl < 0);
  const total = roundMoney(days.reduce((a, d) => a + d.netPnl, 0));
  const stats: DayStats = {
    days: days.length,
    greenDays: green.length,
    redDays: red.length,
    greenRate: green.length + red.length ? green.length / (green.length + red.length) : 0,
    avgDay: days.length ? roundMoney(total / days.length) : 0,
  };
  for (const d of days) {
    if (d.netPnl > 0 && (!stats.bestDay || d.netPnl > stats.bestDay.netPnl)) stats.bestDay = d;
    if (d.netPnl < 0 && (!stats.worstDay || d.netPnl < stats.worstDay.netPnl)) stats.worstDay = d;
  }
  return stats;
}
