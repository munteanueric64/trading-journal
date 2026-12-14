import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { saveAnnotation, type AnnotationInput } from '../../db/annotations';
import { tradeRisk } from '../../domain/risk';
import type { TradeAnnotation } from '../../domain/types';
import { Screenshots } from '../components/Screenshots';
import { db, useLiveQuery } from '../db';
import {
  formatDateTime,
  formatDuration,
  formatMoney,
  formatNumber,
  formatPrice,
  formatR,
  pnlClass,
} from '../format';
import { href } from '../router';

const AUTOSAVE_MS = 600;

export function TradeDetailPage({ id }: { id: string }) {
  const trade = useLiveQuery(() => db.trades.get(id).then((t) => t ?? null), [id]);
  const account = useLiveQuery(
    async () => (trade ? ((await db.accounts.get(trade.accountId)) ?? null) : null),
    [trade?.accountId],
  );
  const spec = useLiveQuery(
    async () => (trade ? ((await db.instruments.get(trade.root)) ?? null) : null),
    [trade?.root],
  );
  const annotation = useLiveQuery(() => db.annotations.get(id).then((a) => a ?? null), [id]);
  const siblings = useLiveQuery(
    async () =>
      trade
        ? (await db.trades.where('accountId').equals(trade.accountId).sortBy('openTime')).map(
            (t) => t.id,
          )
        : [],
    [trade?.accountId],
  );

  if (trade === undefined) return null;
  if (trade === null) {
    return (
      <div class="card empty">
        Trade not found. It may have been removed by an undone import.{' '}
        <a href={href('trades')}>Back to trades</a>
      </div>
    );
  }

  const currency = account?.currency ?? 'USD';
  const index = siblings?.indexOf(trade.id) ?? -1;
  const prev = index > 0 ? siblings?.[index - 1] : undefined;
  const next = index >= 0 ? siblings?.[index + 1] : undefined;

  return (
    <>
      <div class="row">
        <a href={href('trades', { account: trade.accountId })}>← Trades</a>
        <span class="spacer" />
        {prev ? (
          <a href={href('trade', { id: prev })}>‹ Previous</a>
        ) : (
          <span class="muted">‹ Previous</span>
        )}
        {next ? (
          <a href={href('trade', { id: next })}>Next ›</a>
        ) : (
          <span class="muted">Next ›</span>
        )}
      </div>
      <h1>
        {trade.symbol}{' '}
        <span class={trade.direction === 'long' ? 'profit' : 'loss'}>{trade.direction}</span>{' '}
        <span class="muted small">
          {account?.name ?? ''} · {trade.tradingDay}
        </span>
      </h1>

      <div class="card">
        <div class="kpis">
          <Kpi label="Net P&L">
            <span class={pnlClass(trade.netPnl)}>
              {trade.status === 'open' ? 'open' : formatMoney(trade.netPnl, currency, true)}
            </span>
          </Kpi>
          <Kpi label="Gross">{formatMoney(trade.grossPnl, currency, true)}</Kpi>
          <Kpi label="Costs">
            {formatMoney(-(trade.commissions + trade.fees) + trade.swap, currency)}
          </Kpi>
          <Kpi label="Size">{formatNumber(trade.maxPosition)}</Kpi>
          <Kpi label="Entry">{formatPrice(trade.avgEntry)}</Kpi>
          <Kpi label="Exit">{formatPrice(trade.avgExit)}</Kpi>
          {!trade.brokerPnl && <Kpi label="Points">{formatNumber(trade.points)}</Kpi>}
          <Kpi label="Duration">
            {trade.closeTime ? formatDuration(trade.closeTime - trade.openTime) : '—'}
          </Kpi>
        </div>
        <p class="muted small">
          Opened {formatDateTime(trade.openTime)}
          {trade.closeTime ? ` · closed ${formatDateTime(trade.closeTime)}` : ''}
          {trade.brokerPnl ? ' · P&L from the broker report' : ''}
        </p>
      </div>

      {annotation !== undefined && (
        <AnnotationEditor
          key={id}
          tradeId={id}
          initial={annotation}
          riskFor={(a) => tradeRisk(trade, a, spec ?? undefined)}
          brokerPnl={trade.brokerPnl}
          currency={currency}
        />
      )}

      <Screenshots target={{ tradeId: id }} />

      <div class="card table-wrap">
        <h2>Executions</h2>
        <table class="data">
          <thead>
            <tr>
              <th>Time</th>
              <th>Side</th>
              <th>Role</th>
              <th class="num">Qty</th>
              <th class="num">Price</th>
              <th class="num">Commission</th>
              {trade.brokerPnl && <th class="num">Broker profit</th>}
            </tr>
          </thead>
          <tbody>
            {trade.executions.map((e, i) => (
              <tr key={i}>
                <td>{formatDateTime(e.time)}</td>
                <td class={e.side === 'buy' ? 'profit' : 'loss'}>{e.side}</td>
                <td>{e.role}</td>
                <td class="num">{formatNumber(e.qty)}</td>
                <td class="num">{formatPrice(e.price)}</td>
                <td class="num">{formatMoney(-e.commission, currency)}</td>
                {trade.brokerPnl && (
                  <td class="num">
                    {e.brokerProfit === undefined ? '' : formatMoney(e.brokerProfit, currency)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Kpi({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="kpi">
      <div class="label">{label}</div>
      <div class="value">{children}</div>
    </div>
  );
}

interface Draft {
  setup: string;
  tags: string[];
  notes: string;
  rating: number | undefined;
  rulesFollowed: boolean | undefined;
  initialStop: string;
  riskAmount: string;
}

function toDraft(a: TradeAnnotation | null): Draft {
  return {
    setup: a?.setup ?? '',
    tags: a?.tags ?? [],
    notes: a?.notes ?? '',
    rating: a?.rating,
    rulesFollowed: a?.rulesFollowed,
    initialStop: a?.initialStop === undefined ? '' : String(a.initialStop),
    riskAmount: a?.riskAmount === undefined ? '' : String(a.riskAmount),
  };
}

function parseNumber(text: string): number | undefined {
  const value = Number(text.replace(',', '.').trim());
  return text.trim() === '' || !Number.isFinite(value) ? undefined : value;
}

function toInput(d: Draft): AnnotationInput {
  const input: AnnotationInput = { tags: d.tags };
  if (d.setup) input.setup = d.setup;
  if (d.notes) input.notes = d.notes;
  if (d.rating !== undefined) input.rating = d.rating;
  if (d.rulesFollowed !== undefined) input.rulesFollowed = d.rulesFollowed;
  const stop = parseNumber(d.initialStop);
  if (stop !== undefined) input.initialStop = stop;
  const risk = parseNumber(d.riskAmount);
  if (risk !== undefined) input.riskAmount = risk;
  return input;
}

function AnnotationEditor(props: {
  tradeId: string;
  initial: TradeAnnotation | null;
  riskFor: (a: AnnotationInput) => ReturnType<typeof tradeRisk>;
  brokerPnl: boolean;
  currency: string;
}) {
  const { tradeId, initial, riskFor, brokerPnl, currency } = props;
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [status, setStatus] = useState<'saved' | 'pending' | 'error'>('saved');
  const [tagText, setTagText] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(draft);
  const allTags = useLiveQuery(() => db.tags.orderBy('name').toArray()) ?? [];
  const allSetups = useLiveQuery(() => db.setups.orderBy('name').toArray()) ?? [];

  const save = (d: Draft) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    saveAnnotation(db, tradeId, toInput(d)).then(
      () => {
        if (latest.current === d) setStatus('saved');
      },
      (error: unknown) => {
        console.error('Saving the annotation failed', error);
        setStatus('error');
      },
    );
  };

  const update = (patch: Partial<Draft>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    setStatus('pending');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save(next), AUTOSAVE_MS);
  };

  // Flush a pending save when leaving the trade.
  useEffect(
    () => () => {
      if (timer.current !== undefined) save(latest.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const addTag = (name: string) => {
    const tag = name.trim();
    setTagText('');
    if (!tag || draft.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return;
    update({ tags: [...draft.tags, tag] });
  };

  const risk = riskFor(toInput(draft));
  const suggestions = allTags.filter(
    (t) => !draft.tags.some((d) => d.toLowerCase() === t.name.toLowerCase()),
  );

  return (
    <div class="card">
      <div class="row">
        <h2>Journal</h2>
        <span class="spacer" />
        <span class={`small ${status === 'error' ? 'loss' : 'muted'}`} aria-live="polite">
          {status === 'saved' ? 'Saved' : status === 'pending' ? 'Saving…' : 'Not saved'}
        </span>
      </div>
      <div class="form">
        <label class="field">
          <span>Setup</span>
          <input
            list="setup-names"
            value={draft.setup}
            placeholder="e.g. Opening range breakout"
            onInput={(e) => update({ setup: e.currentTarget.value })}
          />
          <datalist id="setup-names">
            {allSetups.map((s) => (
              <option key={s.id} value={s.name} />
            ))}
          </datalist>
        </label>
        <div class="field">
          <span>Rating</span>
          <div class="stars" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={draft.rating === n}
                aria-label={`${n} star${n > 1 ? 's' : ''}`}
                class={draft.rating !== undefined && n <= draft.rating ? 'on' : ''}
                onClick={() => update({ rating: draft.rating === n ? undefined : n })}
              >
                ★
              </button>
            ))}
          </div>
        </div>
        <label class="field">
          <span>Rules followed</span>
          <select
            value={draft.rulesFollowed === undefined ? '' : draft.rulesFollowed ? 'yes' : 'no'}
            onChange={(e) => {
              const v = e.currentTarget.value;
              update({ rulesFollowed: v === '' ? undefined : v === 'yes' });
            }}
          >
            <option value="">—</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
        {!brokerPnl && (
          <label class="field">
            <span>Initial stop (price)</span>
            <input
              inputMode="decimal"
              value={draft.initialStop}
              onInput={(e) => update({ initialStop: e.currentTarget.value })}
            />
          </label>
        )}
        <label class="field">
          <span>Initial risk ({currency})</span>
          <input
            inputMode="decimal"
            value={draft.riskAmount}
            placeholder={brokerPnl ? 'needed for R' : 'overrides the stop'}
            onInput={(e) => update({ riskAmount: e.currentTarget.value })}
          />
        </label>
        <div class="field">
          <span>R-multiple</span>
          <strong class={pnlClass(risk.r)}>{formatR(risk.r)}</strong>
          <span class="muted small">
            {risk.risk === undefined
              ? 'Enter the initial stop or risk'
              : `Risk ${formatMoney(risk.risk, currency)}`}
          </span>
        </div>
        <div class="field wide">
          <span>Tags</span>
          <div class="chips">
            {draft.tags.map((t) => (
              <span key={t} class="chip">
                {t}
                <button
                  type="button"
                  aria-label={`Remove tag ${t}`}
                  onClick={() => update({ tags: draft.tags.filter((x) => x !== t) })}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              list="tag-names"
              value={tagText}
              placeholder="Add tag, Enter"
              onInput={(e) => {
                const v = e.currentTarget.value;
                if (v.endsWith(',')) addTag(v.slice(0, -1));
                else setTagText(v);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTag(tagText);
                } else if (e.key === 'Backspace' && !tagText && draft.tags.length) {
                  update({ tags: draft.tags.slice(0, -1) });
                }
              }}
              onBlur={() => tagText && addTag(tagText)}
            />
            <datalist id="tag-names">
              {suggestions.map((t) => (
                <option key={t.id} value={t.name} />
              ))}
            </datalist>
          </div>
          {suggestions.length > 0 && (
            <div class="chips">
              {suggestions.slice(0, 20).map((t) => (
                <button key={t.id} type="button" class="chip add" onClick={() => addTag(t.name)}>
                  + {t.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <label class="field wide">
          <span>Notes</span>
          <textarea
            rows={5}
            value={draft.notes}
            placeholder="What did you see? Why did you enter and exit? What would you do differently?"
            onInput={(e) => update({ notes: e.currentTarget.value })}
          />
        </label>
      </div>
    </div>
  );
}
