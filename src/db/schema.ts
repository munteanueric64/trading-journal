import Dexie, { type EntityTable } from 'dexie';
import { DEFAULT_INSTRUMENTS } from '../domain/instruments';
import type { Trade } from '../domain/pairing';
import type {
  Account,
  Fill,
  ImportBatch,
  InstrumentSpec,
  JournalEntry,
  LedgerEntry,
  Screenshot,
  Setup,
  Tag,
  TradeAnnotation,
} from '../domain/types';

export interface StoredFill extends Fill {
  batchId: string;
}

export interface StoredTrade extends Trade {
  /** Trading day `YYYY-MM-DD` of the trade's open time. */
  tradingDay: string;
}

export interface SettingRow {
  key: string;
  value: unknown;
}

export class JournalDB extends Dexie {
  accounts!: EntityTable<Account, 'id'>;
  importBatches!: EntityTable<ImportBatch, 'id'>;
  fills!: EntityTable<StoredFill, 'id'>;
  trades!: EntityTable<StoredTrade, 'id'>;
  annotations!: EntityTable<TradeAnnotation, 'tradeId'>;
  screenshots!: EntityTable<Screenshot, 'id'>;
  journal!: EntityTable<JournalEntry, 'day'>;
  ledger!: EntityTable<LedgerEntry, 'id'>;
  tags!: EntityTable<Tag, 'id'>;
  setups!: EntityTable<Setup, 'id'>;
  instruments!: EntityTable<InstrumentSpec, 'root'>;
  settings!: EntityTable<SettingRow, 'key'>;

  constructor(name = 'trading-journal') {
    super(name);
    this.version(1).stores({
      accounts: 'id, name, archived',
      importBatches: 'id, accountId, importedAt',
      fills: 'id, accountId, batchId, time, [accountId+time]',
      trades: 'id, accountId, openTime, tradingDay, root, status, [accountId+openTime]',
      annotations: 'tradeId, setup, *tags',
      screenshots: 'id, tradeId, day',
      journal: 'day',
      ledger: 'id, accountId, time, kind, batchId',
      tags: 'id, &name, category',
      setups: 'id, &name',
      instruments: 'root',
      settings: 'key',
    });

    this.on('populate', (tx) => {
      void tx.table('instruments').bulkAdd(DEFAULT_INSTRUMENTS.map((s) => ({ ...s })));
    });
  }
}
