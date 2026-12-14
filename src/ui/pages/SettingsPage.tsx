import { useEffect, useState } from 'preact/hooks';
import { deleteCsvPreset, loadCsvPresets } from '../../db/csvPresets';
import { rebuildAllTrades } from '../../db/repository';
import type { InstrumentSpec } from '../../domain/types';
import { BackupCard } from '../components/BackupCard';
import { db, useLiveQuery } from '../db';
import { themePreference, type ThemePreference } from '../theme';

export function SettingsPage() {
  return (
    <>
      <h1>Settings</h1>
      <div class="card">
        <h2>Appearance</h2>
        <div class="row">
          {(['system', 'light', 'dark'] as ThemePreference[]).map((t) => (
            <label key={t} class="row">
              <input
                type="radio"
                name="theme"
                checked={themePreference.value === t}
                onChange={() => (themePreference.value = t)}
              />
              {t[0]!.toUpperCase() + t.slice(1)}
            </label>
          ))}
        </div>
      </div>
      <BackupCard />
      <CsvPresets />
      <Instruments />
      <DangerZone />
    </>
  );
}

function Instruments() {
  const stored = useLiveQuery(() => db.instruments.orderBy('root').toArray());
  const [rows, setRows] = useState<InstrumentSpec[]>([]);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (stored && !dirty) setRows(stored);
  }, [stored, dirty]);

  const update = (i: number, patch: Partial<InstrumentSpec>) => {
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  return (
    <div class="card">
      <h2>Futures instruments</h2>
      <p class="muted small">
        Point value = currency value of a 1.0 price move for one contract. Defaults follow CME
        contract specs; verify with your broker. Saving recalculates all trades. MT5 accounts use
        the broker's profit and do not need this table.
      </p>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>Root</th>
              <th>Name</th>
              <th class="num">Point value</th>
              <th class="num">Tick size</th>
              <th>Currency</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <input
                    value={r.root}
                    size={6}
                    onInput={(e) => update(i, { root: e.currentTarget.value.toUpperCase() })}
                  />
                </td>
                <td>
                  <input
                    value={r.name}
                    onInput={(e) => update(i, { name: e.currentTarget.value })}
                  />
                </td>
                <td class="num">
                  <input
                    type="number"
                    step="any"
                    value={r.pointValue}
                    size={8}
                    onInput={(e) => update(i, { pointValue: Number(e.currentTarget.value) })}
                  />
                </td>
                <td class="num">
                  <input
                    type="number"
                    step="any"
                    value={r.tickSize}
                    size={8}
                    onInput={(e) => update(i, { tickSize: Number(e.currentTarget.value) })}
                  />
                </td>
                <td>
                  <input
                    value={r.currency}
                    size={4}
                    onInput={(e) => update(i, { currency: e.currentTarget.value.toUpperCase() })}
                  />
                </td>
                <td>
                  <button
                    class="danger"
                    onClick={() => {
                      setRows(rows.filter((_, j) => j !== i));
                      setDirty(true);
                    }}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="row" style={{ marginTop: '0.75rem' }}>
        <button
          onClick={() => {
            setRows([
              ...rows,
              { root: '', name: '', pointValue: 1, tickSize: 0.01, currency: 'USD' },
            ]);
            setDirty(true);
          }}
        >
          Add instrument
        </button>
        <button
          class="primary"
          disabled={!dirty}
          onClick={async () => {
            const valid = rows.filter((r) => r.root.trim() && r.pointValue > 0 && r.tickSize > 0);
            await db.transaction('rw', db.instruments, async () => {
              await db.instruments.clear();
              await db.instruments.bulkPut(valid);
            });
            await rebuildAllTrades(db);
            setDirty(false);
            setMessage(`Saved ${valid.length} instruments and recalculated trades.`);
          }}
        >
          Save and recalculate
        </button>
        {message && <span class="muted small">{message}</span>}
      </div>
    </div>
  );
}

function DangerZone() {
  return (
    <div class="card">
      <h2>Data</h2>
      <p class="muted small">
        Everything is stored in this browser only. Clearing the browser's site data deletes it, so
        download a backup first.
      </p>
      <button
        class="danger"
        onClick={async () => {
          if (
            !confirm(
              'Delete ALL accounts, trades, notes and settings from this browser? This cannot be undone.',
            )
          )
            return;
          db.close();
          await db.delete();
          location.reload();
        }}
      >
        Delete all data
      </button>
    </div>
  );
}

function CsvPresets() {
  const presets = useLiveQuery(() => loadCsvPresets(db)) ?? [];
  if (presets.length === 0) return null;
  return (
    <div class="card">
      <h2>CSV import presets</h2>
      <p class="muted small">
        Saved column mappings. A CSV whose columns match a preset opens with it on the Import page.
      </p>
      <div class="table-wrap">
        <table class="data">
          <tbody>
            {presets.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td class="muted small">
                  {[
                    p.mapping.columns.time,
                    p.mapping.columns.symbol,
                    p.mapping.columns.qty,
                    p.mapping.columns.price,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </td>
                <td>
                  <button
                    class="danger"
                    onClick={() => {
                      if (confirm(`Delete the preset "${p.name}"?`)) void deleteCsvPreset(db, p.id);
                    }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
