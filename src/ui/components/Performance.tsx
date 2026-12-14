import type { ChartConfiguration, TooltipItem } from 'chart.js';
import { useMemo, useState } from 'preact/hooks';
import {
  inRange,
  localToday,
  presetRange,
  RANGE_PRESETS,
  type DayRange,
  type RangePreset,
} from '../../app/dateRange';
import { dailySummaries, dayStats } from '../../domain/daily';
import { buildSpecIndex } from '../../domain/instruments';
import { tradeRisk } from '../../domain/risk';
import { tradeStats } from '../../domain/stats';
import type { Account, InstrumentSpec, TradeAnnotation } from '../../domain/types';
import type { StoredTrade } from '../../db/schema';
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  formatR,
  pnlClass,
} from '../format';
import { href, navigate } from '../router';
import { ChartCanvas, withAlpha } from './ChartCanvas';

const shortDate = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' });
const shortDay = (day: string) => shortDate.format(new Date(`${day}T12:00:00Z`));

/** Axis ticks: full under 10,000, compact above (`$12K`). */
function axisMoney(value: number | string, currency: string): string {
  const n = Number(value);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    notation: Math.abs(n) >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: 0,
  }).format(n);
}

export function Performance(props: {
  accounts: Account[];
  trades: StoredTrade[];
  annotations: TradeAnnotation[];
  instruments: InstrumentSpec[];
}) {
  const { accounts, trades, annotations, instruments } = props;
  const [accountId, setAccountId] = useState('');
  const [preset, setPreset] = useState<RangePreset>('all');
  const [custom, setCustom] = useState<DayRange>({ from: '', to: '' });
  const range = preset === 'custom' ? custom : presetRange(preset, localToday());

  const scoped = useMemo(
    () =>
      trades.filter(
        (t) => (!accountId || t.accountId === accountId) && inRange(t.tradingDay, range),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trades, accountId, range.from, range.to],
  );
  const currencies = new Set(
    accounts.filter((a) => !accountId || a.id === accountId).map((a) => a.currency),
  );
  const currency = currencies.size === 1 ? [...currencies][0]! : 'USD';
  const stats = useMemo(() => tradeStats(scoped), [scoped]);
  const days = useMemo(() => dailySummaries(scoped), [scoped]);
  const dStats = dayStats(days);

  const rValues = useMemo(() => {
    const notes = new Map(annotations.map((a) => [a.tradeId, a]));
    const specs = buildSpecIndex(instruments);
    return scoped
      .filter((t) => t.status === 'closed')
      .map((t) => tradeRisk(t, notes.get(t.id), specs.get(t.root)).r)
      .filter((r): r is number => r !== undefined);
  }, [scoped, annotations, instruments]);
  const avgR = rValues.length ? rValues.reduce((a, r) => a + r, 0) / rValues.length : undefined;

  // Equity and drawdown per closed trade, with a starting point at zero.
  const closed = useMemo(
    () =>
      scoped
        .filter((t) => t.status === 'closed' && t.netPnl !== null && t.closeTime !== undefined)
        .sort((a, b) => a.closeTime! - b.closeTime! || a.id.localeCompare(b.id)),
    [scoped],
  );
  const labels = ['Start', ...stats.equity.map((p) => shortDate.format(p.time))];
  const equity = [0, ...stats.equity.map((p) => p.equity)];
  const drawdown = [0, ...stats.equity.map((p) => p.drawdown)];

  const lineTooltip = (name: string) => ({
    callbacks: {
      title: (items: TooltipItem<'line'>[]) => {
        const i = items[0]!.dataIndex;
        const t = closed[i - 1];
        return t ? `${formatDateTime(t.closeTime!)} · ${t.symbol}` : 'Start';
      },
      label: (item: TooltipItem<'line'>) => {
        const t = closed[item.dataIndex - 1];
        const lines = [`${formatMoney(item.parsed.y, currency, true)}  ${name}`];
        if (t) lines.push(`${formatMoney(t.netPnl, currency, true)}  trade`);
        return lines;
      },
    },
  });

  const noData = closed.length === 0;

  return (
    <>
      <div class="row filters" role="group" aria-label="Performance filters">
        <h2 style={{ margin: 0 }}>Performance</h2>
        <span class="spacer" />
        <select
          aria-label="Account"
          value={accountId}
          onChange={(e) => setAccountId(e.currentTarget.value)}
        >
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Date range"
          value={preset}
          onChange={(e) => {
            const p = e.currentTarget.value as RangePreset;
            if (p === 'custom' && preset !== 'custom') setCustom(range);
            setPreset(p);
          }}
        >
          {RANGE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        {preset === 'custom' && (
          <>
            <input
              type="date"
              aria-label="From"
              value={custom.from}
              onInput={(e) => setCustom({ ...custom, from: e.currentTarget.value })}
            />
            <input
              type="date"
              aria-label="To"
              value={custom.to}
              onInput={(e) => setCustom({ ...custom, to: e.currentTarget.value })}
            />
          </>
        )}
      </div>
      {currencies.size > 1 && (
        <p class="muted small">Accounts with different currencies are summed as if USD.</p>
      )}

      <div class="card">
        <div class="kpis">
          <Kpi label="Net P&L" cls={pnlClass(stats.netPnl)}>
            {formatMoney(stats.netPnl, currency, true)}
          </Kpi>
          <Kpi label="Trades">{String(stats.trades)}</Kpi>
          <Kpi label="Win rate">{stats.trades ? formatPercent(stats.winRate) : '—'}</Kpi>
          <Kpi label="Profit factor">{stats.trades ? formatNumber(stats.profitFactor) : '—'}</Kpi>
          <Kpi label="Expectancy" cls={pnlClass(stats.expectancy)}>
            {formatMoney(stats.expectancy, currency)}
          </Kpi>
          <Kpi label="Avg win" cls="profit">
            {stats.wins ? formatMoney(stats.avgWin, currency) : '—'}
          </Kpi>
          <Kpi label="Avg loss" cls="loss">
            {stats.losses ? formatMoney(stats.avgLoss, currency) : '—'}
          </Kpi>
          <Kpi label="Max drawdown" cls={pnlClass(stats.maxDrawdown)}>
            {formatMoney(stats.maxDrawdown, currency)}
          </Kpi>
          <Kpi label="Avg R">
            {avgR === undefined ? '—' : `${formatR(avgR)} (${rValues.length})`}
          </Kpi>
          <Kpi label="Green days">{dStats.days ? `${dStats.greenDays} / ${dStats.days}` : '—'}</Kpi>
          <Kpi label="Best day" cls="profit">
            {dStats.bestDay ? formatMoney(dStats.bestDay.netPnl, currency, true) : '—'}
          </Kpi>
          <Kpi label="Worst day" cls="loss">
            {dStats.worstDay ? formatMoney(dStats.worstDay.netPnl, currency, true) : '—'}
          </Kpi>
          <Kpi label="Avg day" cls={pnlClass(dStats.avgDay)}>
            {dStats.days ? formatMoney(dStats.avgDay, currency, true) : '—'}
          </Kpi>
        </div>
      </div>

      {noData ? (
        <div class="card empty">No closed trades in this range.</div>
      ) : (
        <div class="grid charts">
          <div class="card">
            <h2>Equity</h2>
            <p class="muted small chart-sub">Cumulative net P&L after each closed trade</p>
            <ChartCanvas<'line'>
              label={`Equity curve: ${formatMoney(stats.netPnl, currency, true)} over ${stats.trades} trades`}
              deps={[equity, currency]}
              build={(c): ChartConfiguration<'line'> => ({
                type: 'line',
                data: {
                  labels,
                  datasets: [
                    {
                      data: equity,
                      borderColor: c.accent,
                      backgroundColor: withAlpha(c.accent, 0.1),
                      fill: 'origin',
                      borderWidth: 2,
                      borderJoinStyle: 'round',
                      borderCapStyle: 'round',
                      pointRadius: 0,
                      pointHoverRadius: 5,
                      pointHoverBackgroundColor: c.accent,
                      pointHoverBorderColor: c.surface,
                      pointHoverBorderWidth: 2,
                      tension: 0,
                    },
                  ],
                },
                options: baseOptions(c, currency, lineTooltip('equity')),
              })}
            />
          </div>
          <div class="card">
            <h2>Drawdown</h2>
            <p class="muted small chart-sub">
              Distance below the equity peak · max {formatMoney(stats.maxDrawdown, currency)}
            </p>
            <ChartCanvas<'line'>
              label={`Drawdown chart, maximum ${formatMoney(stats.maxDrawdown, currency)}`}
              deps={[drawdown, currency]}
              build={(c): ChartConfiguration<'line'> => {
                const options = baseOptions(c, currency, lineTooltip('below peak'));
                options.scales!.y!.max = 0;
                return {
                  type: 'line',
                  data: {
                    labels,
                    datasets: [
                      {
                        data: drawdown,
                        borderColor: c.loss,
                        backgroundColor: withAlpha(c.loss, 0.1),
                        fill: 'origin',
                        borderWidth: 2,
                        pointRadius: 0,
                        pointHoverRadius: 5,
                        pointHoverBackgroundColor: c.loss,
                        pointHoverBorderColor: c.surface,
                        pointHoverBorderWidth: 2,
                      },
                    ],
                  },
                  options,
                };
              }}
            />
          </div>
          <div class="card wide">
            <h2>Daily net P&L</h2>
            <p class="muted small chart-sub">
              {dStats.greenDays} green · {dStats.redDays} red ·{' '}
              {dStats.days - dStats.greenDays - dStats.redDays} flat · click a bar to open the day
            </p>
            <ChartCanvas<'bar'>
              label={`Daily net P&L for ${days.length} trading days`}
              deps={[days, currency]}
              build={(c): ChartConfiguration<'bar'> => ({
                type: 'bar',
                data: {
                  labels: days.map((d) => shortDay(d.day)),
                  datasets: [
                    {
                      data: days.map((d) => d.netPnl),
                      backgroundColor: days.map((d) => (d.netPnl >= 0 ? c.profit : c.loss)),
                      hoverBackgroundColor: days.map((d) =>
                        withAlpha(d.netPnl >= 0 ? c.profit : c.loss, 0.75),
                      ),
                      borderRadius: 4,
                      borderSkipped: 'start',
                      maxBarThickness: 24,
                    },
                  ],
                },
                options: {
                  onClick: (_e, elements) => {
                    const d = elements[0] && days[elements[0].index];
                    if (d) navigate('calendar', { day: d.day });
                  },
                  onHover: (e, elements) => {
                    const target = e.native?.target as HTMLElement | undefined;
                    if (target) target.style.cursor = elements.length ? 'pointer' : 'default';
                  },
                  ...baseOptions(c, currency, {
                    callbacks: {
                      title: (items: TooltipItem<'bar'>[]) => days[items[0]!.dataIndex]!.day,
                      label: (item: TooltipItem<'bar'>) => {
                        const d = days[item.dataIndex]!;
                        return [
                          `${formatMoney(d.netPnl, currency, true)}  net`,
                          `${d.trades} ${d.trades === 1 ? 'trade' : 'trades'} · ${d.wins} won · ${d.losses} lost`,
                        ];
                      },
                    },
                  }),
                },
              })}
            />
            <details class="small">
              <summary>Table</summary>
              <div class="table-wrap">
                <table class="data">
                  <thead>
                    <tr>
                      <th>Trading day</th>
                      <th class="num">Trades</th>
                      <th class="num">Won</th>
                      <th class="num">Lost</th>
                      <th class="num">Net P&L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...days].reverse().map((d) => (
                      <tr key={d.day}>
                        <td>
                          <a href={href('calendar', { day: d.day })}>{d.day}</a>
                        </td>
                        <td class="num">{d.trades}</td>
                        <td class="num">{d.wins}</td>
                        <td class="num">{d.losses}</td>
                        <td class={`num ${pnlClass(d.netPnl)}`}>
                          {formatMoney(d.netPnl, currency, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
      )}
    </>
  );
}

function baseOptions(
  c: { text: string; muted: string; grid: string; surface: string },
  currency: string,
  tooltip: object,
) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false as const,
    interaction: { mode: 'index' as const, intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: c.surface,
        titleColor: c.muted,
        bodyColor: c.text,
        borderColor: c.grid,
        borderWidth: 1,
        padding: 10,
        displayColors: false,
        bodyFont: { weight: 'bold' as const },
        ...tooltip,
      },
    },
    scales: {
      x: {
        grid: { display: false, color: c.grid },
        border: { color: c.grid },
        ticks: { color: c.muted, maxRotation: 0, autoSkip: true, autoSkipPadding: 16 },
      },
      y: {
        grid: { color: c.grid, lineWidth: 1 },
        border: { display: false },
        ticks: {
          color: c.muted,
          maxTicksLimit: 6,
          callback: (v: number | string) => axisMoney(v, currency),
        },
      } as Record<string, unknown> & { max?: number },
    },
  };
}

function Kpi({ label, cls = '', children }: { label: string; cls?: string; children: string }) {
  return (
    <div class="kpi">
      <div class="label">{label}</div>
      <div class={`value ${cls}`}>{children}</div>
    </div>
  );
}
