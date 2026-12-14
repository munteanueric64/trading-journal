import { backupFileName, createBackup, markBackupDone } from '../db/backup';
import { db } from './db';

/** Builds a backup of everything in this browser and downloads it as a JSON file. */
export async function downloadBackup(): Promise<void> {
  const backup = await createBackup(db);
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName(backup.exportedAt);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  await markBackupDone(db, backup.exportedAt);
}
