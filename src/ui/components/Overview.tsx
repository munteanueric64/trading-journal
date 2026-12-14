import type { ChartConfiguration, TooltipItem } from 'chart.js';
import { useMemo, useState } from 'preact/hooks';
import { cumulative, dailyValues, filterTrades, tradeValue, type Unit } from '../../app/dashboard';
import {
  localToday,
  presetRange,
  RANGE_PRESETS,
  type DayRange,
  type RangePreset,
} from '../../app/dateRange';
import { computeBalance } from '../../domain/balance';
import { dayStats } from '../../domain/daily';
import { buildSpecIndex } from '../../domain/instruments';
import { roundMoney } from '../../domain/money';
import { tradeRisk } from '../../domain/risk';
import { tradeStats } from '../../domain/stats';
import type { Account, InstrumentSpec, LedgerEntry, TradeAnnotation } from '../../domain/types';
import type { StoredTrade } from '../../app/records';
import { baseOptions, formatValue } from '../charts/options';
import { formatMoney, formatNumber, formatPercent, formatR, pnlClass } from '../format';
import { href, navigate } from '../router';
import { ChartCanvas, withAlpha } from './ChartCanvas';
import { Donut, RatioBars, SemiGauge } from './Gauges';
import { MiniCalendar } from './MiniCalendar';

const UNIT_KEY = 'dashboard.unit';
const shortDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const shortDay = (day: string) => shortDate.format(new Date(`${day}T12:00:00Z`));
const rowDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: '2-digit',
  timeZone: 'UTC',
});

function loadUnit(): Unit {
  return localStorage.getItem(UNIT_KEY) === 'R' ? 'R' : '$';
}

/** `$ | R` switch. */
function UnitSwitch({ unit, setUnit }: { unit: Unit; setUnit: (u: Unit) => void }) {
  return (
    <div class="segmented small-seg" role="group" aria-label="Show values in">
      {(['$', 'R'] as const).map((u) => (
        <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)}>
          {u}
        </button>
      ))}
    </div>
  );
}

/** Dashboard body: filters, KPI cards, charts, recent trades and the month calendar. */
export function Overview(props: {
  accounts: Account[];
  trades: StoredTrade[];
  ledger: LedgerEntry[];
  annotations: TradeAnnotation[];
  instruments: InstrumentSpec[];
}) {
  const { accounts, trades, ledger, annotations, instruments } = props;
  const [preset, setPreset] = useState<RangePreset>('all');
  const [custom, setCustom] = useState<DayRange>({ from: '', to: '' });
  const [accountId, setAccountId] = useState('');
  const [root, setRoot] = useState('');
  const [setup, setSetup] = useState('');
  const [unit, setUnitState] = useState<Unit>(loadUnit);
  const setUnit = (u: Unit) => {
    localStorage.setItem(UNIT_KEY, u);
    setUnitState(u);
  };
  const today = localToday();
  const range = preset === 'custom' ? custom : presetRange(preset, today);

  const notes = useMemo(() => new Map(annotations.map((a) => [a.tradeId, a])), [annotations]);
  const specs = useMemo(() => buildSpecIndex(instruments), [instruments]);
  const rOf = useMemo(() => {
    const cache = new Map<string, number | undefined>();
    return (t: StoredTrade) => {
      if (!cache.has(t.id)) cache.set(t.id, tradeRisk(t, notes.get(t.id), specs.get(t.root)).r);
      return cache.get(t.id);
    };
  }, [notes, specs]);

  const scoped = useMemo(
    () => filterTrades(trades, { range, accountId, root, setup }, notes),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trades, range.from, range.to, accountId, root, setup, notes],
  );
  const roots = useMemo(() => [...new Set(trades.map((t) => t.root))].sort(), [trades]);
  const setups = useMemo(
    () => [...new Set(annotations.flatMap((a) => (a.setup ? [a.setup] : [])))].sort(),
    [annotations],
  );
  const currencies = new Set(
    accounts.filter((a) => !accountId || a.id === accountId).map((a) => a.currency),
  );
  const currency = currencies.size === 1 ? [...currencies][0]! : 'USD';

  const stats = useMemo(() => tradeStats(scoped), [scoped]);
  const moneyDays = useMemo(() => dailyValues(scoped, '$', rOf), [scoped, rOf]);
  const days = useMemo(
    () => (unit === '$' ? moneyDays : dailyValues(scoped, 'R', rOf)),
    [unit, moneyDays, scoped, rOf],
  );
  const dStats = dayStats(moneyDays);
  const curve = cumulative(days);
  const rValues = scoped.flatMap((t) => {
    const v = tradeValue(t, 'R', rOf);
    return v === undefined ? [] : [v];
  });
  const totalR = roundMoney(rValues.reduce((a, r) => a + r, 0));
  const avgR = rValues.length ? totalR / rValues.length : undefined;
  const costs = roundMoney(
    scoped
      .filter((t) => t.status === 'closed' && t.netPnl !== null)
      .reduce((a, t) => a + t.commissions + t.fees - t.swap, 0),
  );
  const recent = [...scoped].sort((a, b) => b.openTime - a.openTime).slice(0, 10);
  const lastDay = moneyDays.at(-1)?.day;
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  return (
    <>
      <div class="page-head">
        <h1>Dashboard</h1>
        <div class="filters" role="group" aria-label="Dashboard filters">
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
          <select aria-label="Symbol" value={root} onChange={(e) => setRoot(e.currentTarget.value)}>
            <option value="">All symbols</option>
            {roots.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <select
            aria-label="Setup"
            value={setup}
            onChange={(e) => setSetup(e.currentTarget.value)}
          >
            <option value="">All setups</option>
            {setups.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <UnitSwitch unit={unit} setUnit={setUnit} />
        </div>
      </div>
      {currencies.size > 1 && (
        <p class="muted small">Accounts with different currencies are summed as if USD.</p>
      )}
      {unit === 'R' && (
        <p class="muted small">
          R counts only trades with an initial stop or risk ({rValues.length} of {stats.trades}).
        </p>
      )}

      <div class="kpi-row">
        <div class="card kpi-card">
          <div class="kpi-title">
            Net P&L <span class="count">{stats.trades}</span>
          </div>
          <div class={`kpi-big ${pnlClass(unit === '$' ? stats.netPnl : totalR)}`}>
            {unit === '$' ? formatMoney(stats.netPnl, currency, true) : formatR(totalR)}
          </div>
          <div class="kpi-sub">
            {unit === '$'
              ? `Gross ${formatMoney(roundMoney(stats.netPnl + costs), currency)} · Costs ${formatMoney(costs, currency)}`
              : `${formatMoney(stats.netPnl, currency, true)} net`}
          </div>
        </div>
        <div class="card kpi-card with-figure">
          <div>
            <div class="kpi-title">Trade win %</div>
            <div class="kpi-big">{stats.trades ? formatPercent(stats.winRate) : '—'}</div>
            <div class="kpi-sub">Expectancy {formatMoney(stats.expectancy, currency)}</div>
          </div>
          <SemiGauge
            good={stats.wins}
            neutral={stats.breakeven}
            bad={stats.losses}
            label={`${stats.wins} won, ${stats.breakeven} breakeven, ${stats.losses} lost`}
          />
        </div>
        <div class="card kpi-card with-figure">
          <div>
            <div class="kpi-title">Profit factor</div>
            <div class="kpi-big">{stats.trades ? formatNumber(stats.profitFactor) : '—'}</div>
            <div class="kpi-sub">Avg R {avgR === undefined ? '—' : formatR(avgR)}</div>
          </div>
          <Donut
            good={stats.grossProfit}
            bad={-stats.grossLoss}
            label={`Gross profit ${formatMoney(stats.grossProfit, currency)}, gross loss ${formatMoney(stats.grossLoss, currency)}`}
          />
        </div>
        <div class="card kpi-card with-figure">
          <div>
            <div class="kpi-title">Day win %</div>
            <div class="kpi-big">{dStats.days ? formatPercent(dStats.greenRate) : '—'}</div>
            <div class="kpi-sub">
              {dStats.days} trading {dStats.days === 1 ? 'day' : 'days'}
            </div>
          </div>
          <SemiGauge
            good={dStats.greenDays}
            neutral={dStats.days - dStats.greenDays - dStats.redDays}
            bad={dStats.redDays}
            label={`${dStats.greenDays} green days, ${dStats.redDays} red days`}
          />
        </div>
        <div class="card kpi-card with-figure">
          <div>
            <div class="kpi-title">Avg win / avg loss</div>
            <div class="kpi-big">
              {stats.wins && stats.losses ? formatNumber(stats.avgWin / -stats.avgLoss) : '—'}
            </div>
            <div class="kpi-sub">Max DD {formatMoney(stats.maxDrawdown, currency)}</div>
          </div>
          <RatioBars
            win={stats.avgWin}
            loss={stats.avgLoss}
            winText={formatMoney(stats.avgWin, currency)}
            lossText={formatMoney(stats.avgLoss, currency)}
          />
        </div>
      </div>

      <div class="dash-row three">
        <AccountsCard accounts={accounts} trades={trades} ledger={ledger} />
        <div class="card">
          <h2>Daily net cumulative P&L</h2>
          {days.length === 0 ? (
            <p class="muted">No closed trades in this range.</p>
          ) : (
            <ChartCanvas<'line'>
              label={`Cumulative ${unit === 'R' ? 'R' : 'P&L'} over ${days.length} trading days: ${formatValue(curve.at(-1) ?? 0, unit, currency)}`}
              deps={[days, unit, currency]}
              height={260}
              build={(c): ChartConfiguration<'line'> => {
                const end = curve.at(-1) ?? 0;
                const color = end >= 0 ? c.profit : c.loss;
                return {
                  type: 'line',
                  data: {
                    labels: days.map((d) => shortDay(d.day)),
                    datasets: [
                      {
                        data: curve,
                        borderColor: color,
                        backgroundColor: withAlpha(color, 0.12),
                        fill: 'origin',
                        borderWidth: 2,
                        borderJoinStyle: 'round',
                        pointRadius: days.length > 40 ? 0 : 3,
                        pointBackgroundColor: color,
                        pointHoverRadius: 5,
                        pointHoverBorderColor: c.surface,
                        pointHoverBorderWidth: 2,
                      },
                    ],
                  },
                  options: baseOptions(c, unit, currency, {
                    callbacks: {
                      title: (items: TooltipItem<'line'>[]) => days[items[0]!.dataIndex]!.day,
                      label: (item: TooltipItem<'line'>) => [
                        `${formatValue(item.parsed.y ?? 0, unit, currency)}  cumulative`,
                        `${formatValue(days[item.dataIndex]!.netPnl, unit, currency)}  day`,
                      ],
                    },
                  }),
                };
              }}
            />
          )}
        </div>
        <div class="card">
          <h2>Net daily P&L</h2>
          {days.length === 0 ? (
            <p class="muted">No closed trades in this range.</p>
          ) : (
            <>
              <ChartCanvas<'bar'>
                label={`Net daily ${unit === 'R' ? 'R' : 'P&L'} for ${days.length} trading days`}
                deps={[days, unit, currency]}
                height={260}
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
                    ...baseOptions(c, unit, currency, {
                      callbacks: {
                        title: (items: TooltipItem<'bar'>[]) => days[items[0]!.dataIndex]!.day,
                        label: (item: TooltipItem<'bar'>) => {
                          const d = days[item.dataIndex]!;
                          return [
                            `${formatValue(d.netPnl, unit, currency)}  net`,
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
                        <th class="num">Net</th>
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
                            {formatValue(d.netPnl, unit, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </div>
      </div>

      <div class="dash-row two">
        <div class="card">
          <div class="row">
            <h2 style={{ margin: 0 }}>Recent trades</h2>
            <span class="spacer" />
            <a class="small" href={href('trades', accountId ? { account: accountId } : undefined)}>
              View all
            </a>
          </div>
          {recent.length === 0 ? (
            <p class="muted">No trades in this range.</p>
          ) : (
            <div class="table-wrap">
              <table class="data">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Symbol</th>
                    <th>Side</th>
                    <th class="num">Net {unit === 'R' ? 'R' : ''}</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((t) => {
                    const value = tradeValue(t, unit, rOf);
                    return (
                      <tr
                        key={t.id}
                        class="link"
                        onClick={(e) => {
                          if (!(e.target instanceof HTMLAnchorElement))
                            navigate('trade', { id: t.id });
                        }}
                      >
                        <td>{rowDate.format(new Date(`${t.tradingDay}T12:00:00Z`))}</td>
                        <td>
                          <a
                            class="symbol"
                            href={href('trade', { id: t.id })}
                            title={accountById.get(t.accountId)?.name}
                          >
                            {t.symbol}
                          </a>
                        </td>
                        <td>
                          <span class={`side-badge ${t.direction}`}>{t.direction}</span>
                        </td>
                        <td class={`num strong ${pnlClass(value)}`}>
                          {t.status === 'open' ? (
                            <span class="badge">open</span>
                          ) : value === undefined ? (
                            '—'
                          ) : (
                            formatValue(
                              value,
                              unit,
                              accountById.get(t.accountId)?.currency ?? currency,
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <MiniCalendar
          key={lastDay ?? today}
          days={days}
          unit={unit}
          currency={currency}
          today={today}
          initialMonth={(range.to && range.to < today ? range.to : (lastDay ?? today)).slice(0, 7)}
        />
      </div>
    </>
  );
}

/** Balance and change of every active account, with a link to its details below. */
function AccountsCard(props: {
  accounts: Account[];
  trades: StoredTrade[];
  ledger: LedgerEntry[];
}) {
  return (
    <div class="card">
      <h2>Accounts</h2>
      <ul class="account-list">
        {props.accounts.map((a) => {
          const balance = computeBalance(
            a,
            props.trades.filter((t) => t.accountId === a.id),
            props.ledger.filter((e) => e.accountId === a.id),
          );
          const change = roundMoney(balance.balance - a.startingBalance);
          return (
            <li key={a.id}>
              <a href={href('trades', { account: a.id })} class="account-name">
                {a.name}
              </a>
              <span class="muted small">
                {[a.firm, a.plan].filter(Boolean).join(' · ') || a.kind.replace('prop-', 'prop ')}
              </span>
              <span class="account-balance">{formatMoney(balance.balance, a.currency)}</span>
              <span class={`small ${pnlClass(change)}`}>
                {formatMoney(change, a.currency, true)}
                {a.startingBalance ? ` (${formatPercent(change / a.startingBalance)})` : ''}
              </span>
            </li>
          );
        })}
      </ul>
      <a
        class="small"
        href="#account-details"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('account-details')?.scrollIntoView({ behavior: 'smooth' });
        }}
      >
        Details, fees and payouts ↓
      </a>
    </div>
  );
}
