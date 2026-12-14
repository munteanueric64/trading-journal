import { useMemo, useState } from 'preact/hooks';
import { buildSpecIndex } from '../../domain/instruments';
import { tradeRisk } from '../../domain/risk';
import { isJournaled } from '../../domain/journaled';
import { tradeStats } from '../../domain/stats';
import { JournalMarks, useScreenshotTradeIds } from '../components/JournalMarks';
import { byName, list } from '../api';
import { useLiveQuery } from '../db';
import {
  formatDuration,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
  formatR,
  formatTime,
  pnlClass,
} from '../format';
import { href, navigate } from '../router';

type Outcome = 'all' | 'win' | 'loss';
type JournalFilter = 'all' | 'todo' | 'done' | 'shots';

export function TradesPage({ params }: { params: URLSearchParams }) {
  const accountId = params.get('account') ?? '';
  const accounts = useLiveQuery(() => list('accounts').then(byName)) ?? [];
  const trades = useLiveQuery(
    () => list('trades', accountId ? { field: 'accountId', value: accountId } : undefined),
    [accountId],
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [symbol, setSymbol] = useState('');
  const [outcome, setOutcome] = useState<Outcome>('all');
  const [tag, setTag] = useState('');
  const [setup, setSetup] = useState('');
  const [journal, setJournal] = useState<JournalFilter>('all');
  const withShots = useScreenshotTradeIds();
  const annotationRows = useLiveQuery(() => list('annotations'));
  const specRows = useLiveQuery(() => list('instruments'));
  const annotations = useMemo(
    () => new Map((annotationRows ?? []).map((a) => [a.tradeId, a])),
    [annotationRows],
  );
  const specs = useMemo(() => buildSpecIndex(specRows ?? []), [specRows]);
  const tagNames = useMemo(
    () => [...new Set((annotationRows ?? []).flatMap((a) => a.tags))].sort(),
    [annotationRows],
  );
  const setupNames = useMemo(
    () => [...new Set((annotationRows ?? []).flatMap((a) => (a.setup ? [a.setup] : [])))].sort(),
    [annotationRows],
  );

  const filtered = useMemo(
    () =>
      (trades ?? [])
        .filter((t) => (!from || t.tradingDay >= from) && (!to || t.tradingDay <= to))
        .filter((t) => !symbol || t.root === symbol)
        .filter(
          (t) =>
            outcome === 'all' || (outcome === 'win' ? (t.netPnl ?? 0) > 0 : (t.netPnl ?? 0) < 0),
        )
        .filter((t) => !tag || (annotations.get(t.id)?.tags.includes(tag) ?? false))
        .filter((t) => !setup || annotations.get(t.id)?.setup === setup)
        .filter((t) => {
          if (journal === 'all') return true;
          if (journal === 'shots') return withShots.has(t.id);
          return isJournaled(annotations.get(t.id)) === (journal === 'done');
        })
        .sort((a, b) => b.openTime - a.openTime),
    [trades, from, to, symbol, outcome, tag, setup, journal, annotations, withShots],
  );
  const roots = useMemo(() => [...new Set((trades ?? []).map((t) => t.root))].sort(), [trades]);
  const stats = tradeStats(filtered);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const currency = accountId ? (accountById.get(accountId)?.currency ?? 'USD') : 'USD';

  return (
    <>
      <div class="row">
        <h1>Trades</h1>
        <span class="spacer" />
        <a
          class="btn primary"
          href={href('add-trade', accountId ? { account: accountId } : undefined)}
        >
          + Add trade
        </a>
      </div>
      <div class="card">
        <div class="form">
          <label class="field">
            <span>Account</span>
            <select
              value={accountId}
              onChange={(e) =>
                navigate(
                  'trades',
                  e.currentTarget.value ? { account: e.currentTarget.value } : undefined,
                )
              }
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>From (trading day)</span>
            <input type="date" value={from} onInput={(e) => setFrom(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>To</span>
            <input type="date" value={to} onInput={(e) => setTo(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>Instrument</span>
            <select value={symbol} onChange={(e) => setSymbol(e.currentTarget.value)}>
              <option value="">All</option>
              {roots.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>Result</span>
            <select value={outcome} onChange={(e) => setOutcome(e.currentTarget.value as Outcome)}>
              <option value="all">All</option>
              <option value="win">Winners</option>
              <option value="loss">Losers</option>
            </select>
          </label>
          <label class="field">
            <span>Journal</span>
            <select
              value={journal}
              onChange={(e) => setJournal(e.currentTarget.value as JournalFilter)}
            >
              <option value="all">All</option>
              <option value="todo">Not journaled</option>
              <option value="done">Journaled</option>
              <option value="shots">With screenshots</option>
            </select>
          </label>
          {setupNames.length > 0 && (
            <label class="field">
              <span>Setup</span>
              <select value={setup} onChange={(e) => setSetup(e.currentTarget.value)}>
                <option value="">All</option>
                {setupNames.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          {tagNames.length > 0 && (
            <label class="field">
              <span>Tag</span>
              <select value={tag} onChange={(e) => setTag(e.currentTarget.value)}>
                <option value="">All</option>
                {tagNames.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div class="kpis">
          <div class="kpi">
            <div class="label">Trades</div>
            <div class="value">{stats.trades}</div>
          </div>
          <div class="kpi">
            <div class="label">Net P&L</div>
            <div class={`value ${pnlClass(stats.netPnl)}`}>
              {formatMoney(stats.netPnl, currency, true)}
            </div>
          </div>
          <div class="kpi">
            <div class="label">Win rate</div>
            <div class="value">{stats.trades ? formatPercent(stats.winRate) : '—'}</div>
          </div>
          <div class="kpi">
            <div class="label">Profit factor</div>
            <div class="value">{stats.trades ? formatNumber(stats.profitFactor) : '—'}</div>
          </div>
        </div>
        {!accountId && accounts.length > 1 && (
          <p class="muted small">Totals across accounts assume the same currency.</p>
        )}
      </div>

      {trades && filtered.length === 0 ? (
        <div class="card empty">No trades match.</div>
      ) : (
        <div class="card table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Day</th>
                <th>Time</th>
                {!accountId && <th>Account</th>}
                <th>Symbol</th>
                <th>Side</th>
                <th class="num">Qty</th>
                <th class="num">Entry</th>
                <th class="num">Exit</th>
                <th class="num">Points</th>
                <th class="num">Costs</th>
                <th class="num">Net P&L</th>
                <th class="num">R</th>
                <th class="num">Duration</th>
                <th>Setup / tags</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const acc = accountById.get(t.accountId);
                const note = annotations.get(t.id);
                const risk = tradeRisk(t, note, specs.get(t.root));
                return (
                  <tr
                    key={t.id}
                    class="link"
                    onClick={(e) => {
                      if (!(e.target instanceof HTMLAnchorElement)) navigate('trade', { id: t.id });
                    }}
                  >
                    <td>{t.tradingDay}</td>
                    <td>{formatTime(t.openTime)}</td>
                    {!accountId && <td>{acc?.name ?? '—'}</td>}
                    <td>
                      <a href={href('trade', { id: t.id })}>{t.symbol}</a>
                    </td>
                    <td>
                      <span class={`side-badge ${t.direction}`}>{t.direction}</span>
                    </td>
                    <td class="num">{formatNumber(t.maxPosition)}</td>
                    <td class="num">{formatPrice(t.avgEntry)}</td>
                    <td class="num">{formatPrice(t.avgExit)}</td>
                    <td class="num">{t.brokerPnl ? '—' : formatNumber(t.points)}</td>
                    <td class="num">
                      {formatMoney(-(t.commissions + t.fees) + t.swap, acc?.currency)}
                    </td>
                    <td class={`num ${pnlClass(t.netPnl)}`}>
                      {t.status === 'open' ? (
                        <span class="badge">open</span>
                      ) : (
                        formatMoney(t.netPnl, acc?.currency)
                      )}
                    </td>
                    <td class={`num ${pnlClass(risk.r)}`}>{formatR(risk.r)}</td>
                    <td class="num">
                      {t.closeTime ? formatDuration(t.closeTime - t.openTime) : '—'}
                    </td>
                    <td class="small">
                      <JournalMarks note={note} hasScreenshots={withShots.has(t.id)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
