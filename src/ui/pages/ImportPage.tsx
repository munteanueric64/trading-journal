import { useState } from 'preact/hooks';
import {
  accountFromHints,
  matchAccount,
  reconcile,
  type Reconciliation,
} from '../../app/importPlan';
import { loadCsvPresets, saveCsvPreset } from '../../db/csvPresets';
import { createAccount, importFills, undoImport, updateAccount } from '../../db/repository';
import { computeBalance } from '../../domain/balance';
import type { Account } from '../../domain/types';
import {
  findPreset,
  genericCsvImporter,
  type CsvMapping,
  type CsvPreset,
} from '../../importers/genericCsv';
import { detectImporter } from '../../importers/registry';
import { decodeText } from '../../importers/shared/csv';
import {
  ImportError,
  type ImportFile,
  type Importer,
  type ParsedAccount,
  type ParsedImport,
} from '../../importers/types';
import { AccountForm } from '../components/AccountForm';
import { CsvMapper } from '../components/CsvMapper';
import { db, useLiveQuery } from '../db';
import { formatDateTime, formatMoney, formatNumber } from '../format';
import { href } from '../router';

interface Pending {
  file: ImportFile;
  importer: Importer;
  preview: ParsedImport;
}

interface Result {
  fileName: string;
  account: Account;
  added: number;
  duplicates: number;
  warnings: string[];
  reconciliation: Reconciliation[];
  balance: number;
}

async function knownRoots(): Promise<string[]> {
  return (await db.instruments.toArray()).map((s) => s.root);
}

function errorText(e: unknown): string {
  if (e instanceof ImportError) return e.message;
  if (e instanceof Error) return `Unexpected error: ${e.message}`;
  return String(e);
}

export function ImportPage() {
  const accounts = useLiveQuery(() => db.accounts.toArray()) ?? [];
  const batches =
    useLiveQuery(() => db.importBatches.orderBy('importedAt').reverse().limit(20).toArray()) ?? [];
  const [pending, setPending] = useState<Pending | undefined>();
  const [error, setError] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [over, setOver] = useState(false);
  const [mapping, setMapping] = useState<
    { file: ImportFile; text: string; preset: CsvPreset | undefined; roots: string[] } | undefined
  >();

  const openFile = async (f: File) => {
    setError('');
    setPending(undefined);
    setMapping(undefined);
    try {
      const file: ImportFile = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
      const importer = detectImporter(file);
      if (!importer) {
        if (/\.(csv|txt|tsv)$/i.test(f.name)) {
          const text = decodeText(file.bytes);
          const preset = findPreset(await loadCsvPresets(db), text);
          setMapping({ file, text, preset, roots: await knownRoots() });
          return;
        }
        setError(
          `"${f.name}" is not a supported file. Supported: MotiveWave executions CSV, MT5 trade history report (XLSX or HTML), or any CSV with column mapping.`,
        );
        return;
      }
      // Preview only: timestamps are re-read with the account's timezone when importing.
      const preview = importer.parse(file, {
        knownRoots: await knownRoots(),
        sourceTimezone: 'UTC',
      });
      setPending({ file, importer, preview });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const confirmMapping = async (m: CsvMapping, presetName: string | undefined) => {
    if (!mapping) return;
    setError('');
    try {
      if (presetName) await saveCsvPreset(db, presetName, m);
      const importer = genericCsvImporter(m);
      const preview = importer.parse(mapping.file, { knownRoots: mapping.roots });
      setPending({ file: mapping.file, importer, preview });
      setMapping(undefined);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const runImport = async (parsedPreview: ParsedAccount, target: Account) => {
    if (!pending) return;
    setError('');
    try {
      const parsed = pending.importer.parse(pending.file, {
        knownRoots: await knownRoots(),
        ...(target.sourceTimezone ? { sourceTimezone: target.sourceTimezone } : {}),
      });
      const data = parsed.accounts.find(
        (a) => a.externalAccountId === parsedPreview.externalAccountId,
      );
      if (!data) throw new ImportError('Account not found in the file');
      if (!target.externalIds.includes(data.externalAccountId)) {
        await updateAccount(db, target.id, {
          externalIds: [...target.externalIds, data.externalAccountId],
        });
      }
      const { batch, warnings } = await importFills(db, {
        accountId: target.id,
        source: parsed.source,
        fileName: pending.file.name,
        fills: data.fills,
        ledger: data.ledger,
      });
      const account = (await db.accounts.get(target.id))!;
      const trades = await db.trades.where('accountId').equals(target.id).toArray();
      const summary = computeBalance(
        account,
        trades,
        await db.ledger.where('accountId').equals(target.id).toArray(),
      );
      setResults((r) => [
        {
          fileName: pending.file.name,
          account,
          added: batch.addedFills,
          duplicates: batch.duplicateFills,
          warnings: [...parsed.warnings, ...warnings.map((w) => w.message)],
          reconciliation: reconcile(
            data.reported,
            summary,
            trades.filter((t) => t.status === 'closed').length,
          ),
          balance: summary.balance,
        },
        ...r,
      ]);
      const remaining = pending.preview.accounts.filter(
        (a) => a.externalAccountId !== data.externalAccountId,
      );
      setPending(
        remaining.length
          ? { ...pending, preview: { ...pending.preview, accounts: remaining } }
          : undefined,
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <h1>Import</h1>
      <label
        class={`dropzone ${over ? 'over' : ''}`}
        style={{ display: 'block', cursor: 'pointer' }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer?.files[0];
          if (f) void openFile(f);
        }}
      >
        <strong>Drop a file here or click to choose</strong>
        <div class="muted small" style={{ marginTop: '0.5rem' }}>
          MotiveWave executions (.csv) · MT5 trade history report (.xlsx or .html) · any other CSV
          of executions (you map the columns once). Files are read in your browser and never
          uploaded.
        </div>
        <input
          type="file"
          accept=".csv,.txt,.tsv,.xlsx,.html,.htm"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            if (f) void openFile(f);
            e.currentTarget.value = '';
          }}
        />
      </label>

      {error && (
        <div class="notice" role="alert">
          {error}
        </div>
      )}

      {mapping && (
        <CsvMapper
          key={mapping.file.name}
          fileName={mapping.file.name}
          text={mapping.text}
          knownRoots={mapping.roots}
          preset={mapping.preset}
          onCancel={() => setMapping(undefined)}
          onConfirm={confirmMapping}
        />
      )}

      {pending && (
        <div class="card" style={{ marginTop: '1rem' }}>
          <h2>
            {pending.file.name} <span class="badge">{pending.importer.label}</span>
          </h2>
          {pending.preview.warnings.map((w) => (
            <div class="notice small" key={w}>
              {w}
            </div>
          ))}
          {pending.preview.accounts.length === 0 && (
            <p class="muted">No executions found in this file.</p>
          )}
          {pending.preview.accounts.map((pa) => (
            <TargetChooser
              key={pa.externalAccountId}
              parsed={pa}
              accounts={accounts}
              onImport={(acc) => runImport(pa, acc)}
            />
          ))}
          <button style={{ marginTop: '0.75rem' }} onClick={() => setPending(undefined)}>
            Cancel
          </button>
        </div>
      )}

      {results.map((r, i) => (
        <div class="card" key={i} style={{ marginTop: '1rem' }}>
          <h2>
            Imported {r.fileName} into {r.account.name}
          </h2>
          <p>
            {r.added} new executions, {r.duplicates} already imported. Balance now{' '}
            <strong>{formatMoney(r.balance, r.account.currency)}</strong>.{' '}
            <a href={href('trades', { account: r.account.id })}>View trades</a>
          </p>
          {r.warnings.map((w) => (
            <div class="notice small" key={w}>
              {w}
            </div>
          ))}
          {r.reconciliation.length > 0 && (
            <div class="table-wrap">
              <table class="data">
                <thead>
                  <tr>
                    <th>Check against the report</th>
                    <th class="num">Report</th>
                    <th class="num">Journal</th>
                    <th class="num">Difference</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {r.reconciliation.map((c) => (
                    <tr key={c.label}>
                      <td>{c.label}</td>
                      <td class="num">{formatNumber(c.reported)}</td>
                      <td class="num">{formatNumber(c.computed)}</td>
                      <td class="num">{formatNumber(c.difference)}</td>
                      <td class={c.ok ? 'profit' : 'loss'}>{c.ok ? '✓' : '✗'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}

      <div class="card" style={{ marginTop: '1rem' }}>
        <h2>Import history</h2>
        {batches.length === 0 ? (
          <p class="muted">Nothing imported yet.</p>
        ) : (
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>File</th>
                  <th>Account</th>
                  <th class="num">New</th>
                  <th class="num">Duplicates</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td>{formatDateTime(b.importedAt)}</td>
                    <td>{b.fileName}</td>
                    <td>{accounts.find((a) => a.id === b.accountId)?.name ?? '—'}</td>
                    <td class="num">{b.addedFills}</td>
                    <td class="num">{b.duplicateFills}</td>
                    <td>
                      <button
                        class="danger"
                        onClick={async () => {
                          if (
                            confirm(
                              `Undo the import of ${b.fileName}? Its ${b.addedFills} executions are removed.`,
                            )
                          )
                            await undoImport(db, b.id);
                        }}
                      >
                        Undo
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function TargetChooser({
  parsed,
  accounts,
  onImport,
}: {
  parsed: ParsedAccount;
  accounts: Account[];
  onImport: (account: Account) => Promise<void>;
}) {
  const matched = matchAccount(accounts, parsed.externalAccountId);
  const [choice, setChoice] = useState<string>(matched?.id ?? 'new');
  const [busy, setBusy] = useState(false);
  const target = accounts.find((a) => a.id === choice);
  const days = new Set(parsed.fills.map((f) => new Date(f.time).toISOString().slice(0, 10)));

  return (
    <div class="card">
      <div class="row">
        <strong>Account in file: {parsed.externalAccountId}</strong>
        <span class="muted small">
          {parsed.fills.length} executions · {days.size} days
          {parsed.ledger.length > 0 && ` · ${parsed.ledger.length} balance operations`}
        </span>
      </div>
      <label class="field" style={{ margin: '0.75rem 0', maxWidth: '420px' }}>
        <span>Import into</span>
        <select value={choice} onChange={(e) => setChoice(e.currentTarget.value)}>
          <option value="new">+ Create a new account</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.id === matched?.id ? ' (matched)' : ''}
            </option>
          ))}
        </select>
      </label>
      {choice === 'new' ? (
        <>
          <p class="muted small">
            Check the starting balance, prop firm details and commissions (MotiveWave exports
            contain no commissions; they apply to CSV rows without one) before importing. Everything
            can be changed later.
          </p>
          <AccountForm
            initial={accountFromHints(parsed)}
            submitLabel="Create account and import"
            onSubmit={async (acc) => {
              const created = await createAccount(db, acc);
              await onImport(created);
            }}
          />
        </>
      ) : (
        target && (
          <button
            class="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onImport(target);
              } finally {
                setBusy(false);
              }
            }}
          >
            Import into {target.name}
          </button>
        )
      )}
    </div>
  );
}
