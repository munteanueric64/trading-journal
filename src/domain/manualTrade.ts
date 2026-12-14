import { parseRoot } from './instruments';
import { roundMoney } from './money';
import type { Direction, Fill } from './types';

/** A trade typed in by hand: one entry and (optionally) one exit. */
export interface ManualTradeInput {
  symbol: string;
  direction: Direction;
  qty: number;
  /** UTC epoch ms. */
  entryTime: number;
  entryPrice: number;
  /** UTC epoch ms; omitted for a trade that is still open. */
  exitTime?: number;
  exitPrice?: number;
  /** Total round-turn commission in account currency; omitted → the account's schedule. */
  commission?: number;
  /** Profit as shown by the platform, before commission (needed for CFD/FX, optional otherwise). */
  profit?: number;
}

export type ManualFill = Omit<Fill, 'id' | 'accountId'>;

const PREFIX = 'manual:';

/** External id of the entry fill of a manual trade. */
export function manualExternalId(key: string, leg: 'open' | 'close'): string {
  return `${PREFIX}${key}:${leg}`;
}

/** Extracts the manual trade key from a fill id or external id (`…manual:<key>:open`). */
export function manualKeyOf(id: string): string | undefined {
  const match = /(?:^|\|)manual:([^:|]+):(?:open|close)$/.exec(id);
  return match?.[1];
}

/**
 * Checks a manual trade. `hasSpec` tells whether the instrument's point value is known: without
 * it the P&L cannot be computed, so the platform profit is required.
 */
export function validateManualTrade(input: ManualTradeInput, hasSpec: boolean): string[] {
  const errors: string[] = [];
  if (!input.symbol.trim()) errors.push('Enter the symbol.');
  if (!(input.qty > 0)) errors.push('Quantity must be greater than 0.');
  if (!Number.isFinite(input.entryTime)) errors.push('Enter the entry date and time.');
  if (!(input.entryPrice > 0)) errors.push('Enter the entry price.');
  const hasExit = input.exitTime !== undefined || input.exitPrice !== undefined;
  if (hasExit) {
    if (input.exitTime === undefined || !Number.isFinite(input.exitTime)) {
      errors.push('Enter the exit time.');
    } else if (input.exitTime < input.entryTime) {
      errors.push('The exit must be after the entry.');
    }
    if (!(input.exitPrice !== undefined && input.exitPrice > 0)) {
      errors.push('Enter the exit price.');
    }
    if (!hasSpec && input.profit === undefined) {
      errors.push(
        `${input.symbol.trim() || 'This instrument'} has no point value in Settings: enter the profit shown by the platform.`,
      );
    }
  } else if (input.profit !== undefined) {
    errors.push('The profit needs an exit.');
  }
  if (input.commission !== undefined && !(input.commission >= 0)) {
    errors.push('Commission cannot be negative.');
  }
  return errors;
}

/** Builds the entry and exit fills of a manual trade. Validate first. */
export function buildManualFills(
  input: ManualTradeInput,
  key: string,
  knownRoots: Iterable<string>,
): ManualFill[] {
  const symbol = input.symbol.trim().toUpperCase();
  const root = parseRoot(symbol, knownRoots);
  const reported = input.commission !== undefined;
  const closed = input.exitTime !== undefined && input.exitPrice !== undefined;
  const total = input.commission ?? 0;
  const openCommission = closed ? roundMoney(total / 2) : total;
  const base = {
    source: 'manual' as const,
    symbol,
    root,
    qty: input.qty,
    commissionReported: reported,
    fees: 0,
    positionId: `${PREFIX}${key}`,
  };
  const fills: ManualFill[] = [
    {
      ...base,
      externalId: manualExternalId(key, 'open'),
      side: input.direction === 'long' ? 'buy' : 'sell',
      price: input.entryPrice,
      time: input.entryTime,
      commission: openCommission,
      seq: 0,
    },
  ];
  if (closed) {
    const close: ManualFill = {
      ...base,
      externalId: manualExternalId(key, 'close'),
      side: input.direction === 'long' ? 'sell' : 'buy',
      price: input.exitPrice!,
      time: input.exitTime!,
      commission: roundMoney(total - openCommission),
      seq: 1,
    };
    if (input.profit !== undefined) close.brokerProfit = input.profit;
    fills.push(close);
  }
  return fills;
}

/** Rebuilds the form input from the stored fills of a manual trade (for editing). */
export function manualTradeFromFills(fills: readonly Fill[]): ManualTradeInput | undefined {
  const open = fills.find((f) => f.externalId.endsWith(':open'));
  if (!open) return undefined;
  const close = fills.find((f) => f.externalId.endsWith(':close'));
  const input: ManualTradeInput = {
    symbol: open.symbol,
    direction: open.side === 'buy' ? 'long' : 'short',
    qty: open.qty,
    entryTime: open.time,
    entryPrice: open.price,
  };
  if (close) {
    input.exitTime = close.time;
    input.exitPrice = close.price;
    if (close.brokerProfit !== undefined) input.profit = close.brokerProfit;
  }
  if (open.commissionReported) {
    input.commission = roundMoney(open.commission + (close?.commission ?? 0));
  }
  return input;
}

/**
 * Estimated P&L for the form preview. `pointValue` undefined → only the platform profit is used.
 * Returns undefined while the trade has no exit.
 */
export function estimateManualPnl(
  input: ManualTradeInput,
  pointValue: number | undefined,
  commissionPerSide: number,
): { points?: number; gross: number; commission: number; net: number } | undefined {
  if (input.exitPrice === undefined || !(input.qty > 0)) return undefined;
  const sign = input.direction === 'long' ? 1 : -1;
  const points = (input.exitPrice - input.entryPrice) * sign;
  let gross: number;
  if (input.profit !== undefined) gross = input.profit;
  else if (pointValue !== undefined) gross = points * input.qty * pointValue;
  else return undefined;
  const commission = input.commission ?? commissionPerSide * input.qty * 2;
  return {
    ...(input.profit === undefined || pointValue !== undefined ? { points } : {}),
    gross: roundMoney(gross),
    commission: roundMoney(commission),
    net: roundMoney(gross - commission),
  };
}
