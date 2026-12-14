import type { ImportedFill, ImportedLedgerEntry } from '../db/repository';
import type { ImportSource, PairingStrategy, Platform } from '../domain/types';

/** Data for one account found in an import file. */
export interface ParsedAccount {
  /** Account id as written in the file (used to match an existing journal account). */
  externalAccountId: string;
  fills: ImportedFill[];
  ledger: ImportedLedgerEntry[];
  /** Suggestions for creating a new journal account from this file. */
  hints: {
    platform: Platform;
    currency?: string;
    pairing?: PairingStrategy;
    startingBalance?: number;
    firm?: string;
  };
  /** Figures reported by the source itself, used to verify the import (e.g. MT5 "Results"). */
  reported?: {
    netProfit?: number;
    totalTrades?: number;
    profitFactor?: number;
    balance?: number;
  };
}

export interface ParsedImport {
  source: ImportSource;
  accounts: ParsedAccount[];
  warnings: string[];
}

export interface ImportFile {
  name: string;
  bytes: Uint8Array;
}

export interface ImportOptions {
  /** IANA timezone for timestamps without an offset (MT5 server time). */
  sourceTimezone?: string;
  /** Known futures roots, used to derive the root from contract symbols. */
  knownRoots: readonly string[];
}

export interface Importer {
  source: ImportSource;
  label: string;
  /** Cheap check on the file name and first bytes. */
  detect(file: ImportFile): boolean;
  parse(file: ImportFile, options: ImportOptions): ParsedImport;
}

export class ImportError extends Error {
  override name = 'ImportError';
}
