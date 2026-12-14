import type { Direction, Side } from './types';

export function directionSign(direction: Direction): 1 | -1 {
  return direction === 'long' ? 1 : -1;
}

export function sideSign(side: Side): 1 | -1 {
  return side === 'buy' ? 1 : -1;
}

/** Price move in the trade's favour, per contract (positive = profit). */
export function pointsMoved(direction: Direction, entry: number, exit: number): number {
  return (exit - entry) * directionSign(direction);
}

/** Gross P&L in currency for a closed quantity. */
export function grossPnl(
  direction: Direction,
  entry: number,
  exit: number,
  qty: number,
  pointValue: number,
): number {
  return pointsMoved(direction, entry, exit) * qty * pointValue;
}

/** Number of ticks for a price distance, rounded to absorb floating point noise. */
export function toTicks(points: number, tickSize: number): number {
  return Math.round((points / tickSize) * 1e6) / 1e6;
}

/** R-multiple: net result divided by the initial risk in currency. Undefined without a valid risk. */
export function rMultiple(netPnl: number, riskAmount: number | undefined): number | undefined {
  if (riskAmount === undefined || !(riskAmount > 0)) return undefined;
  return netPnl / riskAmount;
}

/** Initial risk in currency from entry and stop price. */
export function riskFromStop(
  direction: Direction,
  entry: number,
  stop: number,
  qty: number,
  pointValue: number,
): number | undefined {
  const risk = (entry - stop) * directionSign(direction) * qty * pointValue;
  return risk > 0 ? risk : undefined;
}
