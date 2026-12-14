import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AnnotationInput } from '../../app/annotation';
import { tradeRisk } from '../../domain/risk';
import type { TradeAnnotation } from '../../domain/types';
import { isJournaled } from '../../domain/journaled';
import { manualKeyOf } from '../../domain/manualTrade';
import { JournalFields, toDraft, toInput, type JournalDraft } from '../components/JournalFields';
import { Screenshots } from '../components/Screenshots';
import { call, get, getMany, list } from '../api';
import { useLiveQuery } from '../db';
import {
  formatDateTime,
  formatDuration,
  formatMoney,
  formatNumber,
  formatPrice,
  pnlClass,
} from '../format';
import { href, navigate } from '../router';

const AUTOSAVE_MS = 600;

export function TradeDetailPage({ id }: { id: string }) {
  const trade = useLiveQuery(() => get('trades', id).then((t) => t ?? null), [id]);
  const account = useLiveQuery(
    async () => (trade ? ((await get('accounts', trade.accountId)) ?? null) : null),
    [trade?.accountId],
  );
  const spec = useLiveQuery(
    async () => (trade ? ((await get('instruments', trade.root)) ?? null) : null),
    [trade?.root],
  );
  const annotation = useLiveQuery(() => get('annotations', id).then((a) => a ?? null), [id]);
  const siblings = useLiveQuery(
    async () =>
      trade
        ? (await list('trades', { field: 'accountId', value: trade.accountId }))
            .slice()
            .sort((a, b) => a.openTime - b.openTime)
            .map((t) => t.id)
        : [],
    [trade?.accountId],
  );
  // Next trade (after this one, else from the start) that has no journal yet.
  const nextToJournal = useLiveQuery(async () => {
    if (!siblings) return undefined;
    const notes = await getMany('annotations', 'tradeId', siblings);
    const open = siblings.filter((t, i) => t !== id && !isJournaled(notes[i]));
    const index = siblings.indexOf(id);
    return open.find((t) => siblings.indexOf(t) > index) ?? open[0] ?? null;
  }, [siblings, id]);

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
  const manualKey = manualKeyOf(trade.executions[0]?.fillId ?? '');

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
        {nextToJournal && (
          <a href={href('trade', { id: nextToJournal })} title="Next trade without a journal">
            Next to journal »
          </a>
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
          {trade.brokerPnl
            ? manualKey
              ? ' · P&L as entered from the platform'
              : ' · P&L from the broker report'
            : ''}
          {manualKey ? ' · entered manually' : ''}
        </p>
        {manualKey && (
          <div class="row">
            <a class="btn" href={href('add-trade', { edit: trade.id })}>
              Edit trade
            </a>
            <button
              type="button"
              class="danger"
              onClick={() => {
                if (!confirm('Delete this manual trade with its journal and screenshots?')) return;
                void call('deleteManualTrade', trade.accountId, manualKey).then(() =>
                  navigate('trades', { account: trade.accountId }),
                );
              }}
            >
              Delete trade
            </button>
          </div>
        )}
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

function AnnotationEditor(props: {
  tradeId: string;
  initial: TradeAnnotation | null;
  riskFor: (a: AnnotationInput) => ReturnType<typeof tradeRisk>;
  brokerPnl: boolean;
  currency: string;
}) {
  const { tradeId, initial, riskFor, brokerPnl, currency } = props;
  const [draft, setDraft] = useState<JournalDraft>(() => toDraft(initial));
  const [status, setStatus] = useState<'saved' | 'pending' | 'error'>('saved');
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(draft);

  const save = (d: JournalDraft) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    call('saveAnnotation', tradeId, toInput(d)).then(
      () => {
        if (latest.current === d) setStatus('saved');
      },
      (error: unknown) => {
        console.error('Saving the annotation failed', error);
        setStatus('error');
      },
    );
  };

  const update = (patch: Partial<JournalDraft>) => {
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

  return (
    <div class="card">
      <div class="row">
        <h2>Journal</h2>
        <span class="spacer" />
        <span class={`small ${status === 'error' ? 'loss' : 'muted'}`} aria-live="polite">
          {status === 'saved' ? 'Saved' : status === 'pending' ? 'Saving…' : 'Not saved'}
        </span>
      </div>
      <JournalFields
        draft={draft}
        update={update}
        risk={riskFor(toInput(draft))}
        brokerPnl={brokerPnl}
        currency={currency}
      />
    </div>
  );
}
