import { roundMoney } from './money';
import type { Trade } from './pairing';

export interface EquityPoint {
  time: number;
  /** Cumulative net P&L after this trade. */
  equity: number;
  /** Distance below the running peak (≤ 0). */
  drawdown: number;
}

export interface TradeStats {
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** wins / (wins + losses); breakeven trades are excluded. 0 when undefined. */
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  /** grossProfit / |grossLoss|; Infinity without losses, 0 without trades. */
  profitFactor: number;
  avgWin: number;
  avgLoss: number;
  /** Average net P&L per trade. */
  expectancy: number;
  /** Largest peak-to-trough decline of the closed-trade equity curve (≤ 0). */
  maxDrawdown: number;
  largestWin: number;
  largestLoss: number;
  equity: EquityPoint[];
}

/**
 * Statistics on closed trades with a known net P&L, ordered by close time.
 * A trade is a win when net P&L > 0, a loss when < 0.
 */
export function tradeStats(all: readonly Trade[]): TradeStats {
  const trades = all
    .filter(
      (t): t is Trade & { netPnl: number; closeTime: number } =>
        t.status === 'closed' && t.netPnl !== null && t.closeTime !== undefined,
    )
    .sort((a, b) => a.closeTime - b.closeTime || a.id.localeCompare(b.id));

  const winners = trades.filter((t) => t.netPnl > 0);
  const losers = trades.filter((t) => t.netPnl < 0);
  const grossProfit = roundMoney(winners.reduce((a, t) => a + t.netPnl, 0));
  const grossLoss = roundMoney(losers.reduce((a, t) => a + t.netPnl, 0));
  const netPnl = roundMoney(grossProfit + grossLoss);

  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const curve: EquityPoint[] = trades.map((t) => {
    equity = roundMoney(equity + t.netPnl);
    peak = Math.max(peak, equity);
    const drawdown = roundMoney(equity - peak);
    maxDrawdown = Math.min(maxDrawdown, drawdown);
    return { time: t.closeTime, equity, drawdown };
  });

  const decided = winners.length + losers.length;
  return {
    trades: trades.length,
    wins: winners.length,
    losses: losers.length,
    breakeven: trades.length - decided,
    winRate: decided === 0 ? 0 : winners.length / decided,
    netPnl,
    grossProfit,
    grossLoss,
    profitFactor: grossLoss === 0 ? (grossProfit > 0 ? Infinity : 0) : grossProfit / -grossLoss,
    avgWin: winners.length ? roundMoney(grossProfit / winners.length) : 0,
    avgLoss: losers.length ? roundMoney(grossLoss / losers.length) : 0,
    expectancy: trades.length ? roundMoney(netPnl / trades.length) : 0,
    maxDrawdown,
    largestWin: winners.length ? Math.max(...winners.map((t) => t.netPnl)) : 0,
    largestLoss: losers.length ? Math.min(...losers.map((t) => t.netPnl)) : 0,
    equity: curve,
  };
}
