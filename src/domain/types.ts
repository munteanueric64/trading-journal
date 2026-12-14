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

export interface Account {
  id: string;
  name: string;
  platform: Platform;
  broker?: string;
  currency: string;
  pairing: PairingStrategy;
  /** IANA timezone of the timestamps in this account's exports when they carry no offset (MT5 server time). */
  sourceTimezone?: string;
  archived?: boolean;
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
