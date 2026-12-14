import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { localToday } from '../../app/dateRange';
import { buildSpecIndex, parseRoot } from '../../domain/instruments';
import {
  estimateManualPnl,
  validateManualTrade,
  type ManualTradeInput,
} from '../../domain/manualTrade';
import type { Account, Direction } from '../../domain/types';
import { tradeRisk } from '../../domain/risk';
import {
  JournalFields,
  parseNumber,
  toDraft,
  toInput,
  type JournalDraft,
} from '../components/JournalFields';
import { byName, call, list, uploadScreenshot } from '../api';
import { useLiveQuery } from '../db';
import { formatMoney, formatNumber, pnlClass } from '../format';
import { href, navigate } from '../router';

const LAST_KEY = 'addTrade.last';

interface TradeForm {
  accountId: string;
  symbol: string;
  direction: Direction;
  qty: string;
  date: string;
  entryTime: string;
  entryPrice: string;
  exitTime: string;
  exitPrice: string;
  commission: string;
  profit: string;
}

interface Remembered {
  accountId?: string;
  symbol?: string;
  qty?: string;
}

function remembered(): Remembered {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}') as Remembered;
  } catch {
    return {};
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

function localParts(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

/** Local date + `HH:MM` → epoch ms (browser timezone). */
function localTime(date: string, time: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}(:\d{2})?$/.test(time)) return NaN;
  return new Date(`${date}T${time}`).getTime();
}

/** Turns the form into a domain input. An exit time before the entry time means the next day. */
function toTradeInput(f: TradeForm): ManualTradeInput {
  const entryTime = localTime(f.date, f.entryTime);
  const input: ManualTradeInput = {
    symbol: f.symbol,
    direction: f.direction,
    qty: parseNumber(f.qty) ?? 0,
    entryTime,
    entryPrice: parseNumber(f.entryPrice) ?? 0,
  };
  const exitPrice = parseNumber(f.exitPrice);
  if (f.exitTime || exitPrice !== undefined) {
    let exitTime = f.exitTime ? localTime(f.date, f.exitTime) : NaN;
    if (exitTime < entryTime) exitTime += 24 * 3_600_000;
    input.exitTime = exitTime;
    if (exitPrice !== undefined) input.exitPrice = exitPrice;
  }
  const commission = parseNumber(f.commission);
  if (commission !== undefined) input.commission = commission;
  const profit = parseNumber(f.profit);
  if (profit !== undefined) input.profit = profit;
  return input;
}

function fromTradeInput(accountId: string, input: ManualTradeInput): TradeForm {
  const entry = localParts(input.entryTime);
  return {
    accountId,
    symbol: input.symbol,
    direction: input.direction,
    qty: String(input.qty),
    date: entry.date,
    entryTime: entry.time,
    entryPrice: String(input.entryPrice),
    exitTime: input.exitTime === undefined ? '' : localParts(input.exitTime).time,
    exitPrice: input.exitPrice === undefined ? '' : String(input.exitPrice),
    commission: input.commission === undefined ? '' : String(input.commission),
    profit: input.profit === undefined ? '' : String(input.profit),
  };
}

function blankForm(accounts: readonly Account[], params: URLSearchParams): TradeForm {
  const last = remembered();
  const wanted = params.get('account') ?? last.accountId;
  const active = accounts.filter((a) => !a.archived);
  const account = active.find((a) => a.id === wanted) ?? active[0] ?? accounts[0];
  const date = params.get('date');
  return {
    accountId: account?.id ?? '',
    symbol: last.symbol ?? '',
    direction: 'long',
    qty: last.qty ?? '1',
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : localToday(),
    entryTime: '',
    entryPrice: '',
    exitTime: '',
    exitPrice: '',
    commission: '',
    profit: '',
  };
}

export function AddTradePage({ params }: { params: URLSearchParams }) {
  const editId = params.get('edit') ?? '';
  const accounts = useLiveQuery(() => list('accounts').then(byName));
  const editing = useLiveQuery(
    () => (editId ? call('loadManualTrade', editId) : Promise.resolve(null)),
    [editId],
  );
  if (accounts === undefined || editing === undefined) return null;
  if (accounts.length === 0) {
    return (
      <div class="card empty">
        Create an account first: <a href={href('accounts')}>Accounts</a>.
      </div>
    );
  }
  if (editId && !editing) {
    return (
      <div class="card empty">
        Only trades entered manually can be edited. <a href={href('trades')}>Back to trades</a>
      </div>
    );
  }
  return (
    <TradeEntry
      key={editId || 'new'}
      accounts={accounts}
      initial={
        editing ? fromTradeInput(editing.accountId, editing.input) : blankForm(accounts, params)
      }
      edit={editing ? { key: editing.key, tradeId: editId } : undefined}
    />
  );
}

function TradeEntry(props: {
  accounts: readonly Account[];
  initial: TradeForm;
  edit: { key: string; tradeId: string } | undefined;
}) {
  const { accounts, edit } = props;
  const [form, setForm] = useState<TradeForm>(props.initial);
  const [journal, setJournal] = useState<JournalDraft>(() => toDraft(null));
  const [shots, setShots] = useState<File[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ tradeId: string; label: string } | undefined>(undefined);
  const firstField = useRef<HTMLInputElement>(null);
  const specRows = useLiveQuery(() => list('instruments'));
  const symbols = useLiveQuery(async () => {
    const trades = [...(await list('trades', { field: 'accountId', value: form.accountId }))];
    trades.sort((a, b) => b.openTime - a.openTime);
    return [...new Set(trades.map((t) => t.symbol))];
  }, [form.accountId]);

  const specs = useMemo(() => buildSpecIndex(specRows ?? []), [specRows]);
  const account = accounts.find((a) => a.id === form.accountId);
  const currency = account?.currency ?? 'USD';
  const input = toTradeInput(form);
  const root = form.symbol.trim() ? parseRoot(form.symbol, specs.keys()) : '';
  const spec = specs.get(root);
  const commissionRate = account?.commissions[root] ?? 0;
  const estimate = estimateManualPnl(input, spec?.pointValue, commissionRate);
  const usesProfit = input.profit !== undefined || !spec;

  const set = (patch: Partial<TradeForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateJournal = (patch: Partial<JournalDraft>) => setJournal((d) => ({ ...d, ...patch }));

  // Screenshots pasted anywhere on the page are attached to the new trade.
  useEffect(() => {
    if (edit) return undefined;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      setShots((s) => [...s, ...files]);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [edit]);

  // Preview risk/R with what is typed so far (as the trade page will show it).
  const risk = useMemo(() => {
    if (!estimate || !(input.exitPrice && input.qty)) return undefined;
    const exitTime = input.exitTime ?? input.entryTime;
    return tradeRisk(
      {
        id: '',
        accountId: form.accountId,
        symbol: form.symbol,
        root,
        direction: input.direction,
        status: 'closed',
        openTime: input.entryTime,
        closeTime: exitTime,
        entryQty: input.qty,
        exitQty: input.qty,
        maxPosition: input.qty,
        avgEntry: input.entryPrice,
        avgExit: input.exitPrice,
        points: estimate.points ?? 0,
        grossPnl: estimate.gross,
        commissions: estimate.commission,
        fees: 0,
        swap: 0,
        netPnl: estimate.net,
        brokerPnl: usesProfit,
        executions: [],
      },
      toInput(journal),
      spec,
    );
  }, [estimate?.net, journal, input.entryPrice, input.qty, spec, usesProfit]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (another: boolean) => {
    const problems = validateManualTrade(input, spec !== undefined);
    if (!form.accountId) problems.unshift('Choose the account.');
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    try {
      const result = await call('saveManualTrade', {
        accountId: form.accountId,
        input,
        ...(edit ? { key: edit.key } : { annotation: toInput(journal) }),
      });
      localStorage.setItem(
        LAST_KEY,
        JSON.stringify({
          accountId: form.accountId,
          symbol: form.symbol.trim().toUpperCase(),
          qty: form.qty,
        }),
      );
      const tradeId = result.tradeId;
      if (!edit && tradeId) {
        for (const image of shots) await uploadScreenshot({ tradeId }, image);
      }
      if (!another && tradeId) {
        navigate('trade', { id: tradeId });
        return;
      }
      if (tradeId) {
        setSaved({
          tradeId,
          label: `${form.symbol.trim().toUpperCase()} ${form.direction} ${form.qty}`,
        });
      }
      setForm((f) => ({
        ...f,
        entryTime: '',
        entryPrice: '',
        exitTime: '',
        exitPrice: '',
        commission: '',
        profit: '',
      }));
      setJournal(toDraft(null));
      setShots([]);
      firstField.current?.focus();
    } catch (error) {
      console.error('Saving the manual trade failed', error);
      setErrors([`Saving failed: ${error instanceof Error ? error.message : String(error)}`]);
    } finally {
      setBusy(false);
    }
  };

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <>
      <div class="row">
        <a href={edit ? href('trade', { id: edit.tradeId }) : href('trades')}>
          ← {edit ? 'Trade' : 'Trades'}
        </a>
      </div>
      <h1>{edit ? 'Edit manual trade' : 'Add trade'}</h1>
      {saved && (
        <div class="card" role="status">
          Saved <a href={href('trade', { id: saved.tradeId })}>{saved.label}</a>. Enter the next
          one.
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <div class="card">
          <h2>Trade</h2>
          <div class="form">
            <label class="field">
              <span>Account</span>
              <select
                value={form.accountId}
                disabled={Boolean(edit)}
                onChange={(e) => set({ accountId: e.currentTarget.value })}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>Symbol</span>
              <input
                list="manual-symbols"
                value={form.symbol}
                placeholder="e.g. MNQZ6, XAUUSD"
                autoCapitalize="characters"
                required
                onInput={(e) => set({ symbol: e.currentTarget.value })}
              />
              <datalist id="manual-symbols">
                {(symbols ?? []).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <div class="field">
              <span>Side</span>
              <div class="segmented" role="group" aria-label="Side">
                {(['long', 'short'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={form.direction === d}
                    onClick={() => set({ direction: d })}
                  >
                    {d === 'long' ? 'Long ▲' : 'Short ▼'}
                  </button>
                ))}
              </div>
            </div>
            <label class="field">
              <span>Quantity</span>
              <input
                inputMode="decimal"
                value={form.qty}
                required
                onInput={(e) => set({ qty: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>Date (entry)</span>
              <input
                type="date"
                value={form.date}
                required
                onInput={(e) => set({ date: e.currentTarget.value })}
              />
            </label>
          </div>
          <div class="form">
            <label class="field">
              <span>Entry time</span>
              <input
                ref={firstField}
                type="time"
                value={form.entryTime}
                required
                onInput={(e) => set({ entryTime: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>Entry price</span>
              <input
                inputMode="decimal"
                value={form.entryPrice}
                required
                onInput={(e) => set({ entryPrice: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>Exit time</span>
              <input
                type="time"
                value={form.exitTime}
                onInput={(e) => set({ exitTime: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>Exit price</span>
              <input
                inputMode="decimal"
                value={form.exitPrice}
                placeholder="empty = still open"
                onInput={(e) => set({ exitPrice: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>Commission total ({currency})</span>
              <input
                inputMode="decimal"
                value={form.commission}
                placeholder={
                  commissionRate ? `account: ${formatNumber(commissionRate)}/side` : 'optional'
                }
                onInput={(e) => set({ commission: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>Profit from platform ({currency})</span>
              <input
                inputMode="decimal"
                value={form.profit}
                placeholder={spec || !root ? 'optional' : 'required for this symbol'}
                onInput={(e) => set({ profit: e.currentTarget.value })}
              />
            </label>
          </div>
          <p class="muted small">
            Times in your timezone ({timeZone}). An exit time earlier than the entry is taken as the
            next day. Profit from the platform is before commission; leave it empty for futures with
            a known point value.
          </p>
          {estimate && (
            <p class="preview" aria-live="polite">
              {estimate.points !== undefined && <>{formatNumber(estimate.points)} pts · </>}
              Gross {formatMoney(estimate.gross, currency, true)} · Commission{' '}
              {formatMoney(-estimate.commission, currency)} · Net{' '}
              <strong class={pnlClass(estimate.net)}>
                {formatMoney(estimate.net, currency, true)}
              </strong>
            </p>
          )}
        </div>

        {!edit && (
          <div class="card">
            <h2>Journal</h2>
            <JournalFields
              draft={journal}
              update={updateJournal}
              risk={risk}
              brokerPnl={usesProfit}
              currency={currency}
            />
          </div>
        )}

        {!edit && (
          <div class="card">
            <h2>Screenshots</h2>
            <label class="dropzone">
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  const files = [...(e.currentTarget.files ?? [])].filter((f) =>
                    f.type.startsWith('image/'),
                  );
                  setShots((s) => [...s, ...files]);
                  e.currentTarget.value = '';
                }}
              />
              Paste (Ctrl+V) or click to add chart screenshots
            </label>
            {shots.length > 0 && <PendingShots shots={shots} setShots={setShots} />}
          </div>
        )}

        {errors.length > 0 && (
          <div class="notice" role="alert">
            <ul>
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        <div class="row">
          <button type="submit" class="primary" disabled={busy}>
            {edit ? 'Save changes' : 'Save trade'}
          </button>
          {!edit && (
            <button type="button" disabled={busy} onClick={() => void submit(true)}>
              Save &amp; add another
            </button>
          )}
        </div>
      </form>
    </>
  );
}

function PendingShots(props: { shots: File[]; setShots: (f: (s: File[]) => File[]) => void }) {
  const urls = useMemo(() => props.shots.map((s) => URL.createObjectURL(s)), [props.shots]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return (
    <div class="shots">
      {props.shots.map((s, i) => (
        <figure key={urls[i]}>
          <div class="thumb">
            <img src={urls[i]} alt={`Screenshot ${i + 1}`} />
          </div>
          <figcaption class="row">
            <span class="muted small">{s.name || `Screenshot ${i + 1}`}</span>
            <span class="spacer" />
            <button
              type="button"
              class="danger"
              aria-label="Remove screenshot"
              onClick={() => props.setShots((list) => list.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
