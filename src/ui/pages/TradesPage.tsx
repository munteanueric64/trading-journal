import { useMemo, useState } from 'preact/hooks';
import { tradeStats } from '../../domain/stats';
import { db, useLiveQuery } from '../db';
import {
  formatDuration,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
  formatTime,
  pnlClass,
} from '../format';
import { navigate } from '../router';

type Outcome = 'all' | 'win' | 'loss';

export function TradesPage({ params }: { params: URLSearchParams }) {
  const accountId = params.get('account') ?? '';
  const accounts = useLiveQuery(() => db.accounts.orderBy('name').toArray()) ?? [];
  const trades = useLiveQuery(
    () =>
      accountId ? db.trades.where('accountId').equals(accountId).toArray() : db.trades.toArray(),
    [accountId],
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [symbol, setSymbol] = useState('');
  const [outcome, setOutcome] = useState<Outcome>('all');

  const filtered = useMemo(
    () =>
      (trades ?? [])
        .filter((t) => (!from || t.tradingDay >= from) && (!to || t.tradingDay <= to))
        .filter((t) => !symbol || t.root === symbol)
        .filter(
          (t) =>
            outcome === 'all' || (outcome === 'win' ? (t.netPnl ?? 0) > 0 : (t.netPnl ?? 0) < 0),
        )
        .sort((a, b) => b.openTime - a.openTime),
    [trades, from, to, symbol, outcome],
  );
  const roots = useMemo(() => [...new Set((trades ?? []).map((t) => t.root))].sort(), [trades]);
  const stats = tradeStats(filtered);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const currency = accountId ? (accountById.get(accountId)?.currency ?? 'USD') : 'USD';

  return (
    <>
      <h1>Trades</h1>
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
                <th class="num">Duration</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const acc = accountById.get(t.accountId);
                return (
                  <tr key={t.id}>
                    <td>{t.tradingDay}</td>
                    <td>{formatTime(t.openTime)}</td>
                    {!accountId && <td>{acc?.name ?? '—'}</td>}
                    <td>{t.symbol}</td>
                    <td class={t.direction === 'long' ? 'profit' : 'loss'}>{t.direction}</td>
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
                    <td class="num">
                      {t.closeTime ? formatDuration(t.closeTime - t.openTime) : '—'}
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
