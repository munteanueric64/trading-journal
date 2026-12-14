import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  BACKUP_VERSION,
  base64ToBytes,
  bytesToBase64,
  LAST_BACKUP_KEY,
  type BackupFile,
  type EncodedBlob,
} from '../../src/app/backupFormat';
import type { ScreenshotRow, Store } from '../schema';
import { rebuildAllTrades } from './repository';

/**
 * Exports every backed-up table in the same JSON format the browser version used, so backups
 * move both ways. Screenshot images are base64-encoded.
 */
export function createBackup(store: Store, now = Date.now()): BackupFile {
  const tables = {} as BackupFile['tables'];
  for (const name of BACKUP_TABLES) {
    if (name === 'screenshots') continue;
    tables[name] = store[name].all() as unknown as Record<string, unknown>[];
  }
  tables.settings = tables.settings.filter((s) => s.key !== LAST_BACKUP_KEY);
  tables.screenshots = store.screenshots.all('createdAt').map(({ mime, data, ...s }) => {
    const blob: EncodedBlob = { type: mime, base64: bytesToBase64(data) };
    return { ...s, blob } as Record<string, unknown>;
  });
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    app: 'trading-journal',
    tables,
  };
}

/**
 * Replaces all data with the backup's content and rebuilds every account's trades, in one
 * transaction: on failure nothing changes. Validate with `parseBackup` first.
 */
export function restoreBackup(store: Store, backup: BackupFile): void {
  const screenshots: ScreenshotRow[] = backup.tables.screenshots.map((s) => {
    const { blob, ...rest } = s as Record<string, unknown> & { blob: EncodedBlob };
    return { ...rest, mime: blob.type, data: base64ToBytes(blob.base64) } as ScreenshotRow;
  });
  store.tx(() => {
    for (const name of BACKUP_TABLES) store[name].clear();
    store.trades.clear();
    for (const name of BACKUP_TABLES) {
      if (name === 'screenshots') store.screenshots.insertMany(screenshots);
      else (store[name].insertMany as (rows: unknown[]) => void)(backup.tables[name]);
    }
    // The restored data is exactly what the backup holds.
    store.settings.put({ key: LAST_BACKUP_KEY, value: backup.exportedAt });
    rebuildAllTrades(store);
  });
}
