import type { Trade } from '../domain/pairing';
import type { Account, Fill, LedgerEntry, Screenshot } from '../domain/types';

/** A fill as stored, with the import it came from. */
export interface StoredFill extends Fill {
  batchId: string;
}

/** A trade as stored: the derived trade plus its trading day. */
export interface StoredTrade extends Trade {
  /** Trading day `YYYY-MM-DD` of the trade's open time. */
  tradingDay: string;
}

export interface SettingRow {
  key: string;
  value: unknown;
}

/** Fill as produced by an importer, before it is attached to an account. */
export type ImportedFill = Omit<Fill, 'id' | 'accountId'>;

/** Ledger entry as produced by an importer (e.g. MT5 balance deals). */
export type ImportedLedgerEntry = Omit<LedgerEntry, 'id' | 'accountId' | 'batchId'> & {
  externalId: string;
};

/** A screenshot without its image data (the image is fetched by id). */
export type ScreenshotMeta = Omit<Screenshot, 'blob'> & { mime: string };

/** Account fields the user enters; id and creation time are added when it is created. */
export type NewAccount = Omit<Account, 'id' | 'createdAt'>;
