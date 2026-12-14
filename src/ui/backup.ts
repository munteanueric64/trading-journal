import { backupFileName } from '../app/backupFormat';
import { call } from './api';

/** Downloads a backup of the whole journal as a JSON file. */
export async function downloadBackup(): Promise<void> {
  const res = await fetch('/api/backup');
  if (!res.ok) throw new Error(`Backup failed (${res.status}).`);
  const text = await res.text();
  const exportedAt = (JSON.parse(text) as { exportedAt: number }).exportedAt;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName(exportedAt);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  await call('markBackupDone', exportedAt);
}
