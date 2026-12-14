import { DatabaseSync } from 'node:sqlite';
import type { SettingRow, StoredFill, StoredTrade } from '../src/app/records';
import { DEFAULT_INSTRUMENTS } from '../src/domain/instruments';
import type {
  Account,
  ImportBatch,
  InstrumentSpec,
  JournalEntry,
  LedgerEntry,
  Setup,
  Tag,
  TradeAnnotation,
} from '../src/domain/types';
import { col, Table, tableDdl, type TableSpec } from './sqlite';

/** A screenshot as stored: image bytes and their MIME type. */
export interface ScreenshotRow {
  id: string;
  tradeId?: string;
  day?: string;
  mime: string;
  data: Uint8Array;
  caption?: string;
  createdAt: number;
}

export const SPECS = {
  accounts: {
    name: 'accounts',
    key: 'id',
    columns: [
      col('id', 'text'),
      col('name', 'text'),
      col('platform', 'text'),
      col('firm', 'text'),
      col('plan', 'text'),
      col('kind', 'text'),
      col('status', 'text'),
      col('currency', 'text'),
      col('startingBalance', 'real'),
      col('pairing', 'text'),
      col('externalIds', 'json'),
      col('commissions', 'json'),
      col('sourceTimezone', 'text'),
      col('tradingDay', 'text'),
      col('createdAt', 'int'),
      col('archived', 'bool'),
    ],
  },
  importBatches: {
    name: 'import_batches',
    key: 'id',
    columns: [
      col('id', 'text'),
      col('accountId', 'text'),
      col('source', 'text'),
      col('fileName', 'text'),
      col('importedAt', 'int'),
      col('totalFills', 'int'),
      col('addedFills', 'int'),
      col('duplicateFills', 'int'),
    ],
    indexes: [['accountId']],
  },
  fills: {
    name: 'fills',
    key: 'id',
    columns: [
      col('id', 'text'),
      col('accountId', 'text'),
      col('batchId', 'text'),
      col('source', 'text'),
      col('externalId', 'text'),
      col('symbol', 'text'),
      col('root', 'text'),
      col('side', 'text'),
      col('qty', 'real'),
      col('price', 'real'),
      col('time', 'int'),
      col('commission', 'real'),
      col('commissionReported', 'bool'),
      col('fees', 'real'),
      col('swap', 'real'),
      col('brokerProfit', 'real'),
      col('positionId', 'text'),
      col('orderId', 'text'),
      col('stopLoss', 'real'),
      col('takeProfit', 'real'),
      col('seq', 'int'),
    ],
    indexes: [['accountId', 'time'], ['batchId']],
  },
  trades: {
    name: 'trades',
    key: 'id',
    columns: [
      col('id', 'text'),
      col('accountId', 'text'),
      col('symbol', 'text'),
      col('root', 'text'),
      col('direction', 'text'),
      col('status', 'text'),
      col('openTime', 'int'),
      col('closeTime', 'int'),
      col('tradingDay', 'text'),
      col('entryQty', 'real'),
      col('exitQty', 'real'),
      col('maxPosition', 'real'),
      col('avgEntry', 'real'),
      col('avgExit', 'real'),
      col('points', 'real'),
      col('grossPnl', 'real'),
      col('commissions', 'real'),
      col('fees', 'real'),
      col('swap', 'real'),
      col('netPnl', 'real'),
      col('brokerPnl', 'bool'),
      col('initialStop', 'real'),
      col('executions', 'json'),
    ],
    indexes: [['accountId', 'openTime'], ['tradingDay']],
  },
  annotations: {
    name: 'annotations',
    key: 'tradeId',
    columns: [
      col('tradeId', 'text'),
      col('setup', 'text'),
      col('tags', 'json'),
      col('notes', 'text'),
      col('rating', 'int'),
      col('rulesFollowed', 'bool'),
      col('initialStop', 'real'),
      col('riskAmount', 'real'),
      col('updatedAt', 'int'),
    ],
  },
  screenshots: {
    name: 'screenshots',
    key: 'id',
    columns: [
      col('id', 'text'),
      col('tradeId', 'text'),
      col('day', 'text'),
      col('mime', 'text'),
      col('data', 'blob'),
      col('caption', 'text'),
      col('createdAt', 'int'),
    ],
    indexes: [['tradeId'], ['day']],
  },
  journal: {
    name: 'journal',
    key: 'day',
    columns: [
      col('day', 'text'),
      col('preSession', 'text'),
      col('postSession', 'text'),
      col('updatedAt', 'int'),
    ],
  },
  ledger: {
    name: 'ledger',
    key: 'id',
    columns: [
      col('id', 'text'),
      col('accountId', 'text'),
      col('time', 'int'),
      col('kind', 'text'),
      col('amount', 'real'),
      col('affectsBalance', 'bool'),
      col('note', 'text'),
      col('batchId', 'text'),
    ],
    indexes: [['accountId'], ['batchId']],
  },
  tags: {
    name: 'tags',
    key: 'id',
    columns: [
      col('id', 'text'),
      col('name', 'text'),
      col('category', 'text'),
      col('color', 'text'),
    ],
    unique: ['name'],
  },
  setups: {
    name: 'setups',
    key: 'id',
    columns: [col('id', 'text'), col('name', 'text'), col('description', 'text')],
    unique: ['name'],
  },
  instruments: {
    name: 'instruments',
    key: 'root',
    columns: [
      col('root', 'text'),
      col('name', 'text'),
      col('exchange', 'text'),
      col('pointValue', 'real'),
      col('tickSize', 'real'),
      col('currency', 'text'),
      col('commissionPerSide', 'real'),
    ],
  },
  settings: {
    name: 'settings',
    key: 'key',
    columns: [col('key', 'text'), col('value', 'json')],
  },
} satisfies Record<string, TableSpec>;

/**
 * Read-only views for analysis (e.g. `SELECT setup, SUM(net_pnl) FROM v_trades GROUP BY setup`).
 * Times are shown in UTC; trading_day is the futures/calendar trading day the app uses.
 */
const VIEWS = `
DROP VIEW IF EXISTS v_trades;
CREATE VIEW v_trades AS
SELECT
  t.id,
  a.name AS account,
  t.account_id,
  t.trading_day,
  datetime(t.open_time / 1000, 'unixepoch') AS open_utc,
  datetime(t.close_time / 1000, 'unixepoch') AS close_utc,
  (t.close_time - t.open_time) / 1000.0 AS duration_s,
  t.symbol,
  t.root,
  t.direction,
  t.status,
  t.max_position AS size,
  t.avg_entry,
  t.avg_exit,
  t.points,
  t.gross_pnl,
  t.commissions + t.fees - t.swap AS costs,
  t.net_pnl,
  t.broker_pnl,
  n.setup,
  n.tags,
  n.rating,
  n.rules_followed,
  n.initial_stop,
  n.risk_amount,
  n.notes
FROM trades t
JOIN accounts a ON a.id = t.account_id
LEFT JOIN annotations n ON n.trade_id = t.id;

DROP VIEW IF EXISTS v_days;
CREATE VIEW v_days AS
SELECT
  account,
  trading_day,
  COUNT(*) AS trades,
  SUM(net_pnl > 0) AS wins,
  SUM(net_pnl < 0) AS losses,
  ROUND(SUM(net_pnl), 2) AS net_pnl
FROM v_trades
WHERE status = 'closed' AND net_pnl IS NOT NULL
GROUP BY account, trading_day;
`;

/** Current schema version (`PRAGMA user_version`). Add a migration step when changing tables. */
export const SCHEMA_VERSION = 1;

export class Store {
  readonly accounts: Table<Account>;
  readonly importBatches: Table<ImportBatch>;
  readonly fills: Table<StoredFill>;
  readonly trades: Table<StoredTrade>;
  readonly annotations: Table<TradeAnnotation>;
  readonly screenshots: Table<ScreenshotRow>;
  readonly journal: Table<JournalEntry>;
  readonly ledger: Table<LedgerEntry>;
  readonly tags: Table<Tag>;
  readonly setups: Table<Setup>;
  readonly instruments: Table<InstrumentSpec>;
  readonly settings: Table<SettingRow>;
  private depth = 0;

  constructor(readonly db: DatabaseSync) {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
    this.accounts = new Table(db, SPECS.accounts);
    this.importBatches = new Table(db, SPECS.importBatches);
    this.fills = new Table(db, SPECS.fills);
    this.trades = new Table(db, SPECS.trades);
    this.annotations = new Table(db, SPECS.annotations);
    this.screenshots = new Table(db, SPECS.screenshots);
    this.journal = new Table(db, SPECS.journal);
    this.ledger = new Table(db, SPECS.ledger);
    this.tags = new Table(db, SPECS.tags);
    this.setups = new Table(db, SPECS.setups);
    this.instruments = new Table(db, SPECS.instruments);
    this.settings = new Table(db, SPECS.settings);
  }

  /** Opens (or creates) a database file; `:memory:` for tests. */
  static open(path: string): Store {
    const db = new DatabaseSync(path);
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
    return new Store(db);
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (version > SCHEMA_VERSION) {
      throw new Error(
        `The database was created by a newer version of the journal (schema ${version}). Update the app.`,
      );
    }
    if (version < 1) {
      this.db.exec('BEGIN');
      try {
        for (const spec of Object.values(SPECS)) this.db.exec(tableDdl(spec));
        const insert = new Table<InstrumentSpec>(this.db, SPECS.instruments);
        insert.putMany(DEFAULT_INSTRUMENTS.map((s) => ({ ...s })));
        this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
    }
    this.db.exec(VIEWS);
  }

  /** Runs `fn` in a transaction (nested calls join the outer one); rolls back on error. */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) {
      this.depth += 1;
      try {
        return fn();
      } finally {
        this.depth -= 1;
      }
    }
    this.db.exec('BEGIN IMMEDIATE');
    this.depth = 1;
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.depth = 0;
    }
  }

  close(): void {
    this.db.close();
  }
}
