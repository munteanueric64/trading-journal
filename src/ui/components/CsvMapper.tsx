import { useMemo, useState } from 'preact/hooks';
import {
  guessDateOrder,
  guessDecimal,
  guessMapping,
  parseGenericCsv,
  readRows,
  type CsvMapping,
  type CsvPreset,
  type DateOrder,
} from '../../importers/genericCsv';
import { ImportError, type ParsedImport } from '../../importers/types';
import { formatDateTime, formatNumber, formatPrice } from '../format';
import { browserTimezone, TIMEZONES, timezoneLabel } from '../timezones';

type ColumnKey = keyof CsvMapping['columns'];

const FIELDS: { key: ColumnKey; label: string; required?: boolean; help?: string }[] = [
  { key: 'time', label: 'Date / time', required: true },
  { key: 'timeOfDay', label: 'Time (if in its own column)' },
  { key: 'symbol', label: 'Symbol', required: true },
  { key: 'side', label: 'Side (buy/sell)', help: 'Without it, a negative quantity means sell.' },
  { key: 'qty', label: 'Quantity', required: true },
  { key: 'price', label: 'Price', required: true },
  { key: 'commission', label: 'Commission', help: 'Empty cells use the account schedule.' },
  { key: 'fees', label: 'Other fees' },
  { key: 'id', label: 'Execution id', help: 'Recommended: re-imports skip known ids.' },
  { key: 'account', label: 'Account' },
];

const DATE_ORDERS: { id: DateOrder; label: string }[] = [
  { id: 'ymd', label: 'Year-month-day (2026-11-03)' },
  { id: 'mdy', label: 'Month/day/year (11/03/2026)' },
  { id: 'dmy', label: 'Day.month.year (03.11.2026)' },
  { id: 'epoch-s', label: 'Unix seconds' },
  { id: 'epoch-ms', label: 'Unix milliseconds' },
];

/** Initial mapping: a matching preset, else guesses from the header and the first rows. */
export function initialMapping(text: string, preset: CsvPreset | undefined): CsvMapping {
  if (preset) return structuredClone(preset.mapping);
  const rows = readRows(text, { delimiter: 'auto', skipRows: 0 });
  const header = rows[0] ?? [];
  const mapping = guessMapping(header, browserTimezone());
  const sample = (name: string | undefined) => {
    const i = header.findIndex((h) => h.trim() === name);
    return i < 0 ? [] : rows.slice(1, 30).map((r) => r[i] ?? '');
  };
  mapping.dateOrder = guessDateOrder(sample(mapping.columns.time));
  mapping.decimal = guessDecimal(sample(mapping.columns.price));
  return mapping;
}

export function CsvMapper(props: {
  fileName: string;
  text: string;
  knownRoots: readonly string[];
  preset: CsvPreset | undefined;
  onCancel: () => void;
  onConfirm: (mapping: CsvMapping, savePresetAs: string | undefined) => void | Promise<void>;
}) {
  const { fileName, text, knownRoots, preset } = props;
  const [mapping, setMapping] = useState<CsvMapping>(() => initialMapping(text, preset));
  const [savePreset, setSavePreset] = useState(true);
  const [presetName, setPresetName] = useState(
    preset?.name ?? (fileName.replace(/\.[^.]+$/, '').replace(/[_-]?\d[\d_-]*$/, '') || 'CSV'),
  );
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => readRows(text, mapping), [text, mapping.delimiter, mapping.skipRows]);
  const header = rows[0] ?? [];
  const parsed = useMemo((): { ok: ParsedImport } | { error: string } => {
    try {
      return { ok: parseGenericCsv(text, mapping, { knownRoots }) };
    } catch (e) {
      return { error: e instanceof ImportError ? e.message : String(e) };
    }
  }, [text, mapping, knownRoots]);

  const set = (patch: Partial<CsvMapping>) => setMapping({ ...mapping, ...patch });
  const setColumn = (key: ColumnKey, value: string) => {
    const columns = { ...mapping.columns };
    if (value) columns[key] = value;
    else if (key === 'time' || key === 'symbol' || key === 'qty' || key === 'price')
      columns[key] = '';
    else delete columns[key];
    set({ columns });
  };
  const sideIndex = header.findIndex((h) => h.trim() === mapping.columns.side);
  const sideValues =
    sideIndex < 0
      ? []
      : [...new Set(rows.slice(1).map((r) => (r[sideIndex] ?? '').trim()))]
          .filter(Boolean)
          .slice(0, 12);
  const zones = TIMEZONES.includes(mapping.timezone) ? TIMEZONES : [mapping.timezone, ...TIMEZONES];
  const fills = 'ok' in parsed ? parsed.ok.accounts.flatMap((a) => a.fills) : [];

  return (
    <div class="card" style={{ marginTop: '1rem' }}>
      <h2>
        Map the columns of {fileName} <span class="badge">CSV</span>
      </h2>
      <p class="muted small">
        This file is not a known format. Tell the journal which column holds what; the preview below
        updates as you go. Save the mapping as a preset and the next file with the same columns is
        recognised automatically.
        {preset && (
          <>
            {' '}
            Using preset <strong>{preset.name}</strong>.
          </>
        )}
      </p>

      <div class="table-wrap">
        <table class="data small">
          <tbody>
            {rows.slice(0, 4).map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (i === 0 ? <th key={j}>{v}</th> : <td key={j}>{v}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>File</h3>
      <div class="form">
        <label class="field">
          <span>Delimiter</span>
          <select
            value={mapping.delimiter}
            onChange={(e) => set({ delimiter: e.currentTarget.value as CsvMapping['delimiter'] })}
          >
            <option value="auto">Detect</option>
            <option value=",">Comma ,</option>
            <option value=";">Semicolon ;</option>
            <option value={'\t'}>Tab</option>
          </select>
        </label>
        <label class="field">
          <span>Lines before the header</span>
          <input
            type="number"
            min={0}
            value={mapping.skipRows}
            onInput={(e) =>
              set({ skipRows: Math.max(0, Math.floor(Number(e.currentTarget.value) || 0)) })
            }
          />
        </label>
        <label class="field">
          <span>Decimal separator</span>
          <select
            value={mapping.decimal}
            onChange={(e) => set({ decimal: e.currentTarget.value as CsvMapping['decimal'] })}
          >
            <option value=".">Point (1,234.50)</option>
            <option value=",">Comma (1.234,50)</option>
          </select>
        </label>
        <label class="field">
          <span>Date format</span>
          <select
            value={mapping.dateOrder}
            onChange={(e) => set({ dateOrder: e.currentTarget.value as DateOrder })}
          >
            {DATE_ORDERS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Timezone of the times</span>
          <select
            value={mapping.timezone}
            onChange={(e) => set({ timezone: e.currentTarget.value })}
          >
            {zones.map((tz) => (
              <option key={tz} value={tz}>
                {timezoneLabel(tz)}
              </option>
            ))}
          </select>
          <span class="muted small">Used only when a time has no UTC offset.</span>
        </label>
      </div>

      <h3>Columns</h3>
      <div class="form">
        {FIELDS.map((f) => (
          <label class="field" key={f.key}>
            <span>
              {f.label}
              {f.required ? ' *' : ''}
            </span>
            <select
              aria-label={f.label}
              value={mapping.columns[f.key] ?? ''}
              onChange={(e) => setColumn(f.key, e.currentTarget.value)}
            >
              <option value="">{f.required ? 'Choose…' : '— none —'}</option>
              {header.map((h, i) => (
                <option key={i} value={h.trim()}>
                  {h.trim()}
                </option>
              ))}
            </select>
            {f.help && <span class="muted small">{f.help}</span>}
          </label>
        ))}
        {!mapping.columns.account && (
          <label class="field">
            <span>Account name in this file</span>
            <input
              value={mapping.accountName}
              onInput={(e) => set({ accountName: e.currentTarget.value })}
            />
            <span class="muted small">Links later imports to the same journal account.</span>
          </label>
        )}
      </div>

      {mapping.columns.side && (
        <>
          <h3>Side values</h3>
          {sideValues.length > 0 && (
            <p class="muted small">Values in this file: {sideValues.join(', ')}</p>
          )}
          <div class="form">
            <label class="field">
              <span>Buy values (comma separated)</span>
              <input
                value={mapping.buyValues.join(', ')}
                onChange={(e) =>
                  set({ buyValues: e.currentTarget.value.split(',').map((v) => v.trim()) })
                }
              />
            </label>
            <label class="field">
              <span>Sell values</span>
              <input
                value={mapping.sellValues.join(', ')}
                onChange={(e) =>
                  set({ sellValues: e.currentTarget.value.split(',').map((v) => v.trim()) })
                }
              />
            </label>
          </div>
        </>
      )}

      <h3>Preview</h3>
      {'error' in parsed ? (
        <div class="notice" role="alert">
          {parsed.error}
        </div>
      ) : (
        <>
          <p class="small">
            {fills.length} executions in {parsed.ok.accounts.length} account(s):{' '}
            {parsed.ok.accounts.map((a) => a.externalAccountId).join(', ')}
          </p>
          {parsed.ok.warnings.map((w) => (
            <div class="notice small" key={w}>
              {w}
            </div>
          ))}
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr>
                  <th>Time (your timezone)</th>
                  <th>Symbol</th>
                  <th>Root</th>
                  <th>Side</th>
                  <th class="num">Qty</th>
                  <th class="num">Price</th>
                  <th class="num">Commission</th>
                </tr>
              </thead>
              <tbody>
                {fills.slice(0, 6).map((f) => (
                  <tr key={f.externalId}>
                    <td>{formatDateTime(f.time)}</td>
                    <td>{f.symbol}</td>
                    <td>{f.root}</td>
                    <td class={f.side === 'buy' ? 'profit' : 'loss'}>{f.side}</td>
                    <td class="num">{formatNumber(f.qty)}</td>
                    <td class="num">{formatPrice(f.price)}</td>
                    <td class="num">
                      {f.commissionReported ? formatNumber(f.commission) : 'schedule'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div class="row" style={{ marginTop: '0.75rem' }}>
        <label class="row small">
          <input
            type="checkbox"
            checked={savePreset}
            onChange={(e) => setSavePreset(e.currentTarget.checked)}
          />
          Save as preset
        </label>
        {savePreset && (
          <input
            aria-label="Preset name"
            value={presetName}
            onInput={(e) => setPresetName(e.currentTarget.value)}
          />
        )}
        <span class="spacer" />
        <button onClick={props.onCancel}>Cancel</button>
        <button
          class="primary"
          disabled={
            busy || 'error' in parsed || fills.length === 0 || (savePreset && !presetName.trim())
          }
          onClick={async () => {
            setBusy(true);
            try {
              await props.onConfirm(mapping, savePreset ? presetName.trim() : undefined);
            } finally {
              setBusy(false);
            }
          }}
        >
          Continue
        </button>
      </div>
    </div>
  );
}
