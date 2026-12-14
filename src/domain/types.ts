/** Normalized domain types shared by importers, the pairing engine, storage and UI. */

export type Side = 'buy' | 'sell';
export type Direction = 'long' | 'short';

export type Platform = 'rithmic' | 'motivewave' | 'mt5' | 'other';

/** How fills of an account are grouped into trades. */
export type PairingStrategy =
  /** A trade runs from flat to flat per symbol; reversals split the fill (futures, MT5 netting). */
  | 'fifo-flat'
  /** One trade per broker position id (MT5 hedging accounts). */
  | 'position-id';

export type ImportSource = 'motivewave-csv' | 'mt5-report' | 'mt5-bridge' | 'generic-csv';

export type AccountKind = 'prop-evaluation' | 'prop-funded' | 'live' | 'demo' | 'personal';
export type AccountStatus = 'active' | 'passed' | 'failed' | 'closed';

/** Commission per side (per contract/lot) by instrument root, in account currency. */
export type CommissionSchedule = Record<string, number>;

export interface Account {
  id: string;
  name: string;
  platform: Platform;
  /** Prop firm or broker name, e.g. `Lucid Trading`. */
  firm?: string;
  /** Plan/program as named by the firm, e.g. `LucidFlex 25K`. */
  plan?: string;
  kind: AccountKind;
  status: AccountStatus;
  currency: string;
  startingBalance: number;
  pairing: PairingStrategy;
  /** Account id as it appears in exports (used to match imports to this account). */
  externalIds: string[];
  /** Applied to fills whose source reports no commission (e.g. MotiveWave CSV). */
  commissions: CommissionSchedule;
  /** IANA timezone of export timestamps that carry no offset (MT5 server time). */
  sourceTimezone?: string;
  /** Trading day rule: futures use the CME 17:00 Chicago rollover, others the calendar day. */
  tradingDay: 'cme' | 'calendar';
  createdAt: number;
  archived?: boolean;
}

export type LedgerKind =
  | 'deposit'
  | 'withdrawal'
  | 'payout'
  | 'fee'
  | 'adjustment'
  /** Actual balance seen in the platform, used for reconciliation (does not change the balance). */
  | 'balance-check';

/** Money movements that are not trades: prop fees, payouts, deposits, balance checks. */
export interface LedgerEntry {
  id: string;
  accountId: string;
  /** UTC epoch ms. */
  time: number;
  kind: LedgerKind;
  /** Signed effect on the account balance (fees for evaluations are usually paid outside the account: use `affectsBalance: false`). */
  amount: number;
  affectsBalance: boolean;
  note?: string;
  /** Set when the entry was created by an import (e.g. MT5 balance deals). */
  batchId?: string;
}

/** A single execution as imported from a broker/platform export. */
export interface Fill {
  /** Stable id used for de-duplication (derived from account + source + externalId). */
  id: string;
  accountId: string;
  source: ImportSource;
  /** Id as given by the source (order id, ticket, deal id...). */
  externalId: string;
  /** Contract/instrument as traded, e.g. `MNQZ6`, `EURUSD`. */
  symbol: string;
  /** Product root used to look up the instrument spec, e.g. `MNQ`. Same as symbol for CFDs/FX. */
  root: string;
  side: Side;
  /** Always positive. */
  qty: number;
  price: number;
  /** UTC epoch milliseconds. */
  time: number;
  /** Commission in account currency, as a positive cost. */
  commission: number;
  /** False when the source has no commission data; the account's schedule is then applied. */
  commissionReported: boolean;
  /** Other fees (exchange, NFA...) in account currency, as a positive cost. */
  fees: number;
  /** Swap/rollover in account currency (signed: negative is a cost). */
  swap?: number;
  /**
   * Realized profit reported by the broker for this fill, in account currency (MT5 deals).
   * When present for all closing fills of a trade it takes precedence over computed P&L.
   */
  brokerProfit?: number;
  /** Broker position id (MT5). */
  positionId?: string;
  /** Order id, when different from externalId. */
  orderId?: string;
  /** Stop loss / take profit attached to the fill, if the source provides them. */
  stopLoss?: number;
  takeProfit?: number;
  /** Order of the fill within its source file, used as a tie-breaker for identical timestamps. */
  seq: number;
}

export interface InstrumentSpec {
  root: string;
  name: string;
  exchange?: string;
  /** Currency value of a 1.0 price move for one contract. */
  pointValue: number;
  tickSize: number;
  currency: string;
  /** Default round-turn-half (per side) commission, positive, in `currency`. */
  commissionPerSide?: number;
}

export interface ImportBatch {
  id: string;
  accountId: string;
  source: ImportSource;
  fileName: string;
  importedAt: number;
  totalFills: number;
  addedFills: number;
  duplicateFills: number;
}

/** User data attached to a trade. Stored separately so trade rebuilds never lose it. */
export interface TradeAnnotation {
  tradeId: string;
  setup?: string;
  tags: string[];
  notes?: string;
  /** 1–5. */
  rating?: number;
  rulesFollowed?: boolean;
  /** Initial stop price, used for the R-multiple. */
  initialStop?: number;
  /**
   * Initial risk in account currency. Overrides the stop-based risk; needed for MT5/CFD
   * trades, whose contract size is not in the report.
   */
  riskAmount?: number;
  updatedAt: number;
}

export interface Screenshot {
  id: string;
  tradeId?: string;
  /** Trading day `YYYY-MM-DD` for screenshots attached to the daily journal. */
  day?: string;
  blob: Blob;
  caption?: string;
  createdAt: number;
}

export interface JournalEntry {
  /** Trading day `YYYY-MM-DD`. */
  day: string;
  preSession?: string;
  postSession?: string;
  updatedAt: number;
}

export type TagCategory = 'orderflow' | 'mistake' | 'custom';

export interface Tag {
  id: string;
  name: string;
  category: TagCategory;
  color?: string;
}

export interface Setup {
  id: string;
  name: string;
  description?: string;
}
