import { rebuildAllTrades } from './repository';
import type { JournalDB } from './schema';

export const BACKUP_FORMAT = 'trading-journal-backup';
export const BACKUP_VERSION = 1;
export const LAST_BACKUP_KEY = 'lastBackupAt';
export const REMINDER_DAYS_KEY = 'backupReminderDays';
export const DEFAULT_REMINDER_DAYS = 7;

/**
 * Tables in a backup, in restore order. Trades are not included: they are derived from fills and
 * rebuilt after a restore.
 */
export const BACKUP_TABLES = [
  'accounts',
  'importBatches',
  'fills',
  'ledger',
  'annotations',
  'screenshots',
  'journal',
  'tags',
  'setups',
  'instruments',
  'settings',
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

/** Primary key and other required fields per table; used to validate a backup before restore. */
const REQUIRED: Record<BackupTable, Record<string, 'string' | 'number'>> = {
  accounts: { id: 'string', name: 'string', currency: 'string', startingBalance: 'number' },
  importBatches: { id: 'string', accountId: 'string', importedAt: 'number' },
  fills: {
    id: 'string',
    accountId: 'string',
    batchId: 'string',
    symbol: 'string',
    side: 'string',
    qty: 'number',
    price: 'number',
    time: 'number',
  },
  ledger: { id: 'string', accountId: 'string', kind: 'string', amount: 'number', time: 'number' },
  annotations: { tradeId: 'string', updatedAt: 'number' },
  screenshots: { id: 'string', createdAt: 'number' },
  journal: { day: 'string' },
  tags: { id: 'string', name: 'string' },
  setups: { id: 'string', name: 'string' },
  instruments: { root: 'string', pointValue: 'number', tickSize: 'number' },
  settings: { key: 'string' },
};

/** A Blob as stored in a backup file. */
export interface EncodedBlob {
  type: string;
  base64: string;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
  app: string;
  tables: Record<BackupTable, Record<string, unknown>[]>;
}

export class BackupError extends Error {
  override name = 'BackupError';
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Reads every backed-up table; screenshot Blobs are base64-encoded. */
export async function createBackup(db: JournalDB, now = Date.now()): Promise<BackupFile> {
  const tables = {} as BackupFile['tables'];
  await db.transaction(
    'r',
    BACKUP_TABLES.map((t) => db.table(t)),
    async () => {
      for (const name of BACKUP_TABLES) {
        tables[name] = (await db.table(name).toArray()) as Record<string, unknown>[];
      }
    },
  );
  tables.settings = tables.settings.filter((s) => s.key !== LAST_BACKUP_KEY);
  tables.screenshots = await Promise.all(
    tables.screenshots.map(async (s) => {
      const blob = s.blob as Blob;
      const encoded: EncodedBlob = {
        type: blob.type,
        base64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
      };
      return { ...s, blob: encoded };
    }),
  );
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    app: 'trading-journal',
    tables,
  };
}

export function backupFileName(exportedAt: number): string {
  return `trading-journal-backup-${new Date(exportedAt).toISOString().slice(0, 10)}.json`;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Parses and validates a backup file. Throws `BackupError` with a readable message when the file
 * is not a backup, comes from a newer app version, or has missing/invalid rows.
 */
export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('The file is not valid JSON.');
  }
  if (!isObject(data) || data.format !== BACKUP_FORMAT) {
    throw new BackupError('This is not a trading journal backup file.');
  }
  if (typeof data.version !== 'number' || !Number.isInteger(data.version) || data.version < 1) {
    throw new BackupError('The backup has no valid version.');
  }
  if (data.version > BACKUP_VERSION) {
    throw new BackupError(
      `The backup was made by a newer version of the app (format ${data.version}). Reload the app to update it.`,
    );
  }
  if (typeof data.exportedAt !== 'number' || !isObject(data.tables)) {
    throw new BackupError('The backup is incomplete (no export time or tables).');
  }
  const source = data.tables;
  const tables = {} as BackupFile['tables'];
  for (const name of BACKUP_TABLES) {
    const rows = source[name] ?? [];
    if (!Array.isArray(rows)) throw new BackupError(`Table "${name}" is not a list.`);
    const keyField = Object.keys(REQUIRED[name])[0]!;
    const keys = new Set<unknown>();
    rows.forEach((row: unknown, i) => {
      const where = `${name} row ${i + 1}`;
      if (!isObject(row)) throw new BackupError(`${where} is not an object.`);
      for (const [field, type] of Object.entries(REQUIRED[name])) {
        const value = row[field];
        const ok =
          type === 'number'
            ? typeof value === 'number' && Number.isFinite(value)
            : typeof value === 'string';
        if (!ok) throw new BackupError(`${where}: "${field}" is missing or not a ${type}.`);
      }
      if (keys.has(row[keyField])) throw new BackupError(`${where}: duplicate ${keyField}.`);
      keys.add(row[keyField]);
      if (name === 'screenshots') {
        const blob = row.blob;
        if (!isObject(blob) || typeof blob.type !== 'string' || typeof blob.base64 !== 'string') {
          throw new BackupError(`${where}: image data is missing.`);
        }
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(blob.base64)) {
          throw new BackupError(`${where}: image data is not valid base64.`);
        }
      }
    });
    tables[name] = rows as Record<string, unknown>[];
  }

  const accountIds = new Set(tables.accounts.map((a) => a.id));
  for (const name of ['importBatches', 'fills', 'ledger'] as const) {
    const orphan = tables[name].find((r) => !accountIds.has(r.accountId));
    if (orphan) {
      throw new BackupError(
        `${name}: row ${String(orphan.id)} belongs to an account that is not in the backup.`,
      );
    }
  }
  const batchIds = new Set(tables.importBatches.map((b) => b.id));
  const orphanFill = tables.fills.find((f) => !batchIds.has(f.batchId));
  if (orphanFill) {
    throw new BackupError(
      `fills: row ${String(orphanFill.id)} belongs to an import that is not in the backup.`,
    );
  }

  return {
    format: BACKUP_FORMAT,
    version: data.version,
    exportedAt: data.exportedAt,
    app: typeof data.app === 'string' ? data.app : 'trading-journal',
    tables,
  };
}

export interface BackupSummary {
  exportedAt: number;
  accounts: string[];
  counts: Record<BackupTable, number>;
}

export function summarizeBackup(backup: BackupFile): BackupSummary {
  const counts = {} as Record<BackupTable, number>;
  for (const name of BACKUP_TABLES) counts[name] = backup.tables[name].length;
  return {
    exportedAt: backup.exportedAt,
    accounts: backup.tables.accounts.map((a) => String(a.name)),
    counts,
  };
}

/**
 * Replaces all data in the database with the backup's content, then rebuilds every account's
 * trades. Runs in one transaction: on failure nothing is changed.
 */
export async function restoreBackup(db: JournalDB, backup: BackupFile): Promise<void> {
  const screenshots = backup.tables.screenshots.map((s) => {
    const { type, base64 } = s.blob as EncodedBlob;
    return { ...s, blob: new Blob([base64ToBytes(base64)], { type }) };
  });
  const all = [...BACKUP_TABLES.map((t) => db.table(t)), db.trades];
  await db.transaction('rw', all, async () => {
    for (const table of all) await table.clear();
    for (const name of BACKUP_TABLES) {
      const rows = name === 'screenshots' ? screenshots : backup.tables[name];
      if (rows.length) await db.table(name).bulkAdd(rows);
    }
    // The restored data is exactly what the backup holds.
    await db.settings.put({ key: LAST_BACKUP_KEY, value: backup.exportedAt });
  });
  await rebuildAllTrades(db);
}

/** Records the time of a successful backup download. */
export async function markBackupDone(db: JournalDB, now = Date.now()): Promise<void> {
  await db.settings.put({ key: LAST_BACKUP_KEY, value: now });
}

/** True when there is data and no backup was made within `days` days (0 turns the reminder off). */
export function isBackupDue(
  lastBackupAt: number | undefined,
  days: number,
  now: number,
  hasData: boolean,
): boolean {
  if (!hasData || !(days > 0)) return false;
  return lastBackupAt === undefined || now - lastBackupAt >= days * 86_400_000;
}
