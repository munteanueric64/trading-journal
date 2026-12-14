import { roundMoney } from './money';
import type { Direction, Fill, InstrumentSpec, PairingStrategy, Side } from './types';

/** A fill (or the part of a fill) that belongs to a trade. */
export interface Execution {
  fillId: string;
  side: Side;
  qty: number;
  price: number;
  time: number;
  role: 'open' | 'close';
  commission: number;
  fees: number;
  swap: number;
  brokerProfit?: number;
}

export interface Trade {
  /** Deterministic id: id of the first fill (suffix `:r` when the trade starts on a reversal remainder). */
  id: string;
  accountId: string;
  symbol: string;
  root: string;
  direction: Direction;
  status: 'open' | 'closed';
  openTime: number;
  closeTime?: number;
  /** Total quantity opened (sum of entries, scale-ins included). */
  entryQty: number;
  /** Total quantity closed. */
  exitQty: number;
  /** Largest absolute position held during the trade. */
  maxPosition: number;
  avgEntry: number;
  avgExit?: number;
  /** Realized points per contract on the closed quantity (FIFO). */
  points: number;
  /** Realized gross P&L in account currency; null when no instrument spec and no broker profit. */
  grossPnl: number | null;
  commissions: number;
  fees: number;
  swap: number;
  /** grossPnl − commissions − fees + swap; null when grossPnl is null. */
  netPnl: number | null;
  /** True when gross P&L comes from the broker (MT5) instead of being computed. */
  brokerPnl: boolean;
  /** Stop loss attached to the first entry, if the source provides one. */
  initialStop?: number;
  executions: Execution[];
}

export interface PairingWarning {
  code: 'unknown-instrument' | 'missing-position-id' | 'position-overclosed';
  message: string;
  fillId?: string;
  symbol?: string;
}

export interface PairingResult {
  trades: Trade[];
  warnings: PairingWarning[];
}

export interface PairingOptions {
  strategy: PairingStrategy;
  /** Instrument specs by upper-case root. */
  specs: ReadonlyMap<string, InstrumentSpec>;
}

const QTY_EPSILON = 1e-9;
const cleanQty = (q: number) => Math.round(q * 1e8) / 1e8;

function compareFills(a: Fill, b: Fill): number {
  return a.time - b.time || a.seq - b.seq;
}

interface Lot {
  qty: number;
  price: number;
}

class TradeBuilder {
  private readonly executions: Execution[] = [];
  private readonly lots: Lot[] = [];
  private position = 0; // absolute open quantity
  private maxPosition = 0;
  private realizedPoints = 0; // Σ points × qty
  private entryValue = 0;
  private entryQty = 0;
  private exitValue = 0;
  private exitQty = 0;

  constructor(
    readonly id: string,
    readonly direction: Direction,
    readonly first: Fill,
  ) {}

  get openQty(): number {
    return this.position;
  }

  add(fill: Fill, qty: number, role: 'open' | 'close'): void {
    const share = fill.qty > 0 ? qty / fill.qty : 0;
    const execution: Execution = {
      fillId: fill.id,
      side: fill.side,
      qty,
      price: fill.price,
      time: fill.time,
      role,
      commission: fill.commission * share,
      fees: fill.fees * share,
      swap: (fill.swap ?? 0) * share,
    };
    if (fill.brokerProfit !== undefined) execution.brokerProfit = fill.brokerProfit * share;
    this.executions.push(execution);

    if (role === 'open') {
      this.lots.push({ qty, price: fill.price });
      this.position = cleanQty(this.position + qty);
      this.maxPosition = Math.max(this.maxPosition, this.position);
      this.entryValue += qty * fill.price;
      this.entryQty = cleanQty(this.entryQty + qty);
      return;
    }

    const sign = this.direction === 'long' ? 1 : -1;
    let remaining = qty;
    while (remaining > QTY_EPSILON && this.lots.length > 0) {
      const lot = this.lots[0]!;
      const take = Math.min(lot.qty, remaining);
      this.realizedPoints += (fill.price - lot.price) * sign * take;
      lot.qty = cleanQty(lot.qty - take);
      remaining = cleanQty(remaining - take);
      if (lot.qty <= QTY_EPSILON) this.lots.shift();
    }
    const closed = qty - remaining;
    this.position = cleanQty(this.position - closed);
    this.exitValue += closed * fill.price;
    this.exitQty = cleanQty(this.exitQty + closed);
  }

  build(spec: InstrumentSpec | undefined): Trade {
    const closes = this.executions.filter((e) => e.role === 'close');
    const sum = (f: (e: Execution) => number) => this.executions.reduce((a, e) => a + f(e), 0);
    const commissions = roundMoney(sum((e) => e.commission));
    const fees = roundMoney(sum((e) => e.fees));
    const swap = roundMoney(sum((e) => e.swap));

    const brokerPnl = closes.length > 0 && closes.every((e) => e.brokerProfit !== undefined);
    let grossPnl: number | null;
    if (brokerPnl) grossPnl = roundMoney(closes.reduce((a, e) => a + (e.brokerProfit ?? 0), 0));
    else if (closes.length === 0) grossPnl = 0;
    else if (spec) grossPnl = roundMoney(this.realizedPoints * spec.pointValue);
    else grossPnl = null;

    const status = this.position <= QTY_EPSILON && this.exitQty > 0 ? 'closed' : 'open';
    const last = this.executions[this.executions.length - 1]!;

    const trade: Trade = {
      id: this.id,
      accountId: this.first.accountId,
      symbol: this.first.symbol,
      root: this.first.root,
      direction: this.direction,
      status,
      openTime: this.first.time,
      entryQty: this.entryQty,
      exitQty: this.exitQty,
      maxPosition: this.maxPosition,
      avgEntry: this.entryQty > 0 ? this.entryValue / this.entryQty : 0,
      points: this.exitQty > 0 ? this.realizedPoints / this.exitQty : 0,
      grossPnl,
      commissions,
      fees,
      swap,
      netPnl: grossPnl === null ? null : roundMoney(grossPnl - commissions - fees + swap),
      brokerPnl,
      executions: this.executions,
    };
    if (status === 'closed') trade.closeTime = last.time;
    if (this.exitQty > 0) trade.avgExit = this.exitValue / this.exitQty;
    if (this.first.stopLoss !== undefined) trade.initialStop = this.first.stopLoss;
    return trade;
  }
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

function pairFifoFlat(fills: readonly Fill[]): TradeBuilder[] {
  const builders: TradeBuilder[] = [];
  let current: TradeBuilder | undefined;

  for (const fill of fills) {
    let remaining = fill.qty;
    const fillDirection: Direction = fill.side === 'buy' ? 'long' : 'short';

    if (current && current.direction !== fillDirection) {
      const closeQty = Math.min(remaining, current.openQty);
      current.add(fill, closeQty, 'close');
      remaining = cleanQty(remaining - closeQty);
      if (current.openQty <= QTY_EPSILON) current = undefined;
    }

    if (remaining > QTY_EPSILON) {
      if (!current) {
        const isRemainder = remaining < fill.qty;
        current = new TradeBuilder(isRemainder ? `${fill.id}:r` : fill.id, fillDirection, fill);
        builders.push(current);
      }
      current.add(fill, remaining, 'open');
    }
  }
  return builders;
}

function pairByPosition(fills: readonly Fill[], warnings: PairingWarning[]): TradeBuilder[] {
  const first = fills[0]!;
  const direction: Direction = first.side === 'buy' ? 'long' : 'short';
  const builder = new TradeBuilder(first.id, direction, first);
  const openSide: Side = direction === 'long' ? 'buy' : 'sell';

  for (const fill of fills) {
    if (fill.side === openSide) {
      builder.add(fill, fill.qty, 'open');
      continue;
    }
    const closeQty = Math.min(fill.qty, builder.openQty);
    if (fill.qty - closeQty > QTY_EPSILON) {
      warnings.push({
        code: 'position-overclosed',
        message: `Fill closes more than the open quantity of position ${fill.positionId ?? '?'}`,
        fillId: fill.id,
        symbol: fill.symbol,
      });
    }
    builder.add(fill, closeQty, 'close');
  }
  return [builder];
}

/**
 * Groups fills into trades.
 *
 * - `fifo-flat`: per account + symbol, a trade lasts from flat to flat. A fill that reverses the
 *   position is split: one part closes the current trade, the remainder opens a new one.
 * - `position-id`: one trade per account + broker position id (MT5 hedging). Fills without a
 *   position id fall back to `fifo-flat` and produce a warning.
 *
 * Realized P&L is computed FIFO with the instrument's point value, unless every closing
 * execution carries a broker-reported profit (MT5), which is then used as-is.
 */
export function pairFills(fills: readonly Fill[], options: PairingOptions): PairingResult {
  const warnings: PairingWarning[] = [];
  const sorted = [...fills].sort(compareFills);
  const builders: TradeBuilder[] = [];

  if (options.strategy === 'position-id') {
    const withId = sorted.filter((f) => f.positionId !== undefined);
    const withoutId = sorted.filter((f) => f.positionId === undefined);
    for (const f of withoutId) {
      warnings.push({
        code: 'missing-position-id',
        message: `Fill ${f.externalId} has no position id; paired FIFO instead`,
        fillId: f.id,
        symbol: f.symbol,
      });
    }
    for (const group of groupBy(withId, (f) => `${f.accountId}\u0000${f.positionId}`).values()) {
      builders.push(...pairByPosition(group, warnings));
    }
    for (const group of groupBy(withoutId, (f) => `${f.accountId}\u0000${f.symbol}`).values()) {
      builders.push(...pairFifoFlat(group));
    }
  } else {
    for (const group of groupBy(sorted, (f) => `${f.accountId}\u0000${f.symbol}`).values()) {
      builders.push(...pairFifoFlat(group));
    }
  }

  const missingSpecs = new Set<string>();
  const trades = builders.map((b) => {
    const trade = b.build(options.specs.get(b.first.root.toUpperCase()));
    if (trade.grossPnl === null && !missingSpecs.has(trade.root)) {
      missingSpecs.add(trade.root);
      warnings.push({
        code: 'unknown-instrument',
        message: `No instrument spec for ${trade.root}; P&L cannot be computed`,
        symbol: trade.symbol,
      });
    }
    return trade;
  });

  trades.sort((a, b) => a.openTime - b.openTime || a.id.localeCompare(b.id));
  return { trades, warnings };
}
