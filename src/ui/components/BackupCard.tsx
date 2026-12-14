import { useState } from 'preact/hooks';
import {
  BackupError,
  DEFAULT_REMINDER_DAYS,
  LAST_BACKUP_KEY,
  parseBackup,
  REMINDER_DAYS_KEY,
  summarizeBackup,
  type BackupFile,
  type BackupSummary,
} from '../../app/backupFormat';
import { call, setting } from '../api';
import { downloadBackup } from '../backup';
import { useLiveQuery } from '../db';
import { formatDateTime } from '../format';

export function BackupCard() {
  const lastBackupAt = useLiveQuery(() => setting<number>(LAST_BACKUP_KEY).then((v) => v ?? null));
  const reminderDays = useLiveQuery(() =>
    setting<number>(REMINDER_DAYS_KEY).then((v) => v ?? DEFAULT_REMINDER_DAYS),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<
    { text: string; summary: BackupSummary; fileName: string } | undefined
  >(undefined);
  const [saveFirst, setSaveFirst] = useState(true);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      if (!(e instanceof BackupError)) console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const readFile = (file: File) =>
    run(async () => {
      setPending(undefined);
      try {
        const text = await file.text();
        const backup: BackupFile = parseBackup(text);
        setPending({ text, summary: summarizeBackup(backup), fileName: file.name });
      } catch (e) {
        throw e instanceof BackupError ? e : new Error(`Could not read ${file.name}.`);
      }
    });

  const restore = () =>
    run(async () => {
      if (!pending) return;
      if (saveFirst) await downloadBackup();
      await call('restoreBackup', pending.text);
      setMessage(`Restored ${pending.fileName}.`);
      setPending(undefined);
    });

  const c = pending?.summary.counts;
  return (
    <div class="card">
      <h2>Backup</h2>
      <p class="muted small">
        The journal keeps a daily copy of its database in the <code>backups</code> folder next to
        it. A backup file holds everything (accounts, executions, notes and screenshots) in one JSON
        file: keep one somewhere else too. Backups from the browser version restore here.
      </p>
      <p>
        Last backup:{' '}
        <strong>
          {lastBackupAt ? formatDateTime(lastBackupAt) : lastBackupAt === null ? 'never' : '…'}
        </strong>
      </p>
      <div class="row">
        <button class="primary" disabled={busy} onClick={() => run(downloadBackup)}>
          Download backup
        </button>
        <label class="btn">
          Restore from file…
          <input
            type="file"
            accept=".json,application/json"
            hidden
            disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void readFile(file);
            }}
          />
        </label>
        <label class="row small">
          Remind me after
          <input
            type="number"
            min={0}
            max={365}
            style={{ width: '4.5rem' }}
            value={reminderDays ?? DEFAULT_REMINDER_DAYS}
            onChange={(e) => {
              const days = Math.max(0, Math.round(Number(e.currentTarget.value) || 0));
              void call('setSetting', REMINDER_DAYS_KEY, days);
            }}
          />
          days (0 = off)
        </label>
      </div>

      {pending && c && (
        <div class="notice">
          <p>
            <strong>{pending.fileName}</strong> — exported{' '}
            {formatDateTime(pending.summary.exportedAt)}: {c.accounts} account(s)
            {pending.summary.accounts.length
              ? ` (${pending.summary.accounts.join(', ')})`
              : ''}, {c.fills} executions, {c.ledger} ledger entries, {c.annotations} trade notes,{' '}
            {c.screenshots} screenshots, {c.journal} journal days.
          </p>
          <p>
            <strong>Restoring replaces all data in the journal.</strong>
          </p>
          <label class="row small">
            <input
              type="checkbox"
              checked={saveFirst}
              onChange={(e) => setSaveFirst(e.currentTarget.checked)}
            />
            Download a backup of the current data first
          </label>
          <div class="row" style={{ marginTop: '0.5rem' }}>
            <button class="danger" disabled={busy} onClick={restore}>
              Replace all data with this backup
            </button>
            <button disabled={busy} onClick={() => setPending(undefined)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {busy && <p class="muted small">Working…</p>}
      {message && <p class="profit">{message}</p>}
      {error && <p class="loss">{error}</p>}
    </div>
  );
}
