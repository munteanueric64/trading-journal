import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { localToday } from '../../app/dateRange';
import { saveJournalEntry } from '../../db/journal';
import type { StoredTrade } from '../../db/schema';
import { addMonths, isDay, isMonth, monthGrid } from '../../domain/calendar';
import { dailySummaries, type DaySummary } from '../../domain/daily';
import { roundMoney } from '../../domain/money';
import type { Account, JournalEntry } from '../../domain/types';
import { Screenshots } from '../components/Screenshots';
import { db, useLiveQuery } from '../db';
import { JournalMarks, useScreenshotTradeIds } from '../components/JournalMarks';
import { formatMoney, formatPercent, formatPrice, formatTime, pnlClass } from '../format';
import { href, navigate } from '../router';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthTitle = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dayTitle = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `+$1.2K` style for the small calendar cells. */
function compactMoney(value: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    notation: Math.abs(value) >= 1000 ? 'compact' : 'standard',
    maximumFractionDigits: Math.abs(value) >= 1000 ? 1 : 0,
    signDisplay: 'exceptZero',
  }).format(value);
}

export function CalendarPage({ params }: { params: URLSearchParams }) {
  const today = localToday();
  const dayParam = params.get('day') ?? '';
  const selected = isDay(dayParam) ? dayParam : '';
  const monthParam = params.get('month') ?? '';
  const month = isMonth(monthParam) ? monthParam : (selected || today).slice(0, 7);
  const accountId = params.get('account') ?? '';

  const go = (changes: { month?: string; day?: string; account?: string }) => {
    const next: Record<string, string> = {};
    const m = changes.month ?? month;
    const d = changes.day ?? selected;
    const a = changes.account ?? accountId;
    if (m) next.month = m;
    if (d) next.day = d;
    if (a) next.account = a;
    navigate('calendar', next);
  };

  const accounts = useLiveQuery(() => db.accounts.orderBy('name').toArray()) ?? [];
  const weeks = useMemo(() => monthGrid(month), [month]);
  const first = weeks[0]![0]!;
  const last = weeks[weeks.length - 1]![6]!;
  const trades = useLiveQuery(
    () =>
      db.trades
        .where('tradingDay')
        .between(first, last, true, true)
        .filter((t) => !accountId || t.accountId === accountId)
        .toArray(),
    [first, last, accountId],
  );
  const notes = useLiveQuery(
    () => db.journal.where('day').between(first, last, true, true).toArray(),
    [first, last],
  );
  const dayShots = useLiveQuery(
    () => db.screenshots.where('day').between(first, last, true, true).toArray(),
    [first, last],
  );

  const byDay = useMemo(
    () => new Map(dailySummaries(trades ?? []).map((d) => [d.day, d])),
    [trades],
  );
  const journalDays = new Set([
    ...(notes ?? []).map((n) => n.day),
    ...(dayShots ?? []).flatMap((s) => (s.day ? [s.day] : [])),
  ]);
  const shown = accounts.filter((a) => !accountId || a.id === accountId);
  const currencies = new Set(shown.map((a) => a.currency));
  const currency = currencies.size === 1 ? [...currencies][0]! : 'USD';

  const monthDays = [...byDay.values()].filter((d) => d.day.startsWith(month));
  const monthNet = roundMoney(monthDays.reduce((a, d) => a + d.netPnl, 0));
  const green = monthDays.filter((d) => d.netPnl > 0).length;
  const red = monthDays.filter((d) => d.netPnl < 0).length;

  return (
    <>
      <div class="row filters" style={{ marginTop: 0 }}>
        <h1 style={{ margin: 0 }}>{monthTitle.format(new Date(`${month}-15T00:00:00Z`))}</h1>
        <span class="spacer" />
        <select
          aria-label="Account"
          value={accountId}
          onChange={(e) => go({ account: e.currentTarget.value })}
        >
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button aria-label="Previous month" onClick={() => go({ month: addMonths(month, -1) })}>
          ‹
        </button>
        <button onClick={() => go({ month: today.slice(0, 7), day: today })}>Today</button>
        <button aria-label="Next month" onClick={() => go({ month: addMonths(month, 1) })}>
          ›
        </button>
      </div>

      <div class="card">
        <div class="kpis">
          <div class="kpi">
            <div class="label">Month net P&L</div>
            <div class={`value ${pnlClass(monthNet)}`}>{formatMoney(monthNet, currency, true)}</div>
          </div>
          <div class="kpi">
            <div class="label">Trades</div>
            <div class="value">{monthDays.reduce((a, d) => a + d.trades, 0)}</div>
          </div>
          <div class="kpi">
            <div class="label">Green / red days</div>
            <div class="value">
              {green} / {red}
            </div>
          </div>
          <div class="kpi">
            <div class="label">Green day rate</div>
            <div class="value">{green + red ? formatPercent(green / (green + red)) : '—'}</div>
          </div>
        </div>

        <div class="calendar" role="grid" aria-label="Daily net P&L">
          <div class="cal-head" role="row">
            {WEEKDAYS.map((d) => (
              <div key={d} role="columnheader" class={d === 'Sat' || d === 'Sun' ? 'weekend' : ''}>
                {d}
              </div>
            ))}
            <div role="columnheader">Week</div>
          </div>
          {weeks.map((week) => {
            const days = week
              .map((d) => byDay.get(d))
              .filter((d): d is DaySummary => d !== undefined);
            const weekNet = roundMoney(days.reduce((a, d) => a + d.netPnl, 0));
            return (
              <div class="cal-week" role="row" key={week[0]}>
                {week.map((day, i) => {
                  const s = byDay.get(day);
                  const classes = [
                    'cal-day',
                    i >= 5 ? 'weekend' : '',
                    day.startsWith(month) ? '' : 'outside',
                    s ? (s.netPnl > 0 ? 'win' : s.netPnl < 0 ? 'lose' : 'flat') : '',
                    day === today ? 'today' : '',
                    day === selected ? 'selected' : '',
                  ];
                  const label = s
                    ? `${day}: ${formatMoney(s.netPnl, currency, true)}, ${s.trades} ${s.trades === 1 ? 'trade' : 'trades'}`
                    : `${day}: no trades`;
                  return (
                    <button
                      key={day}
                      role="gridcell"
                      class={classes.filter(Boolean).join(' ')}
                      aria-label={label}
                      aria-pressed={day === selected}
                      onClick={() => go({ day: day === selected ? '' : day, month })}
                    >
                      <span class="cal-date">
                        {Number(day.slice(8))}
                        {journalDays.has(day) && (
                          <span class="cal-note" title="Journal">
                            ✎
                          </span>
                        )}
                      </span>
                      {s && (
                        <>
                          <span class="cal-pnl">{compactMoney(s.netPnl, currency)}</span>
                          <span class="cal-count">
                            {s.trades} {s.trades === 1 ? 'trade' : 'trades'}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
                <div class="cal-total" role="gridcell">
                  {days.length > 0 && (
                    <>
                      <span class={`cal-pnl ${pnlClass(weekNet)}`}>
                        {compactMoney(weekNet, currency)}
                      </span>
                      <span class="cal-count">
                        {days.length} {days.length === 1 ? 'day' : 'days'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {currencies.size > 1 && (
          <p class="muted small">Accounts with different currencies are summed as if USD.</p>
        )}
      </div>

      {selected ? (
        <DayPanel
          key={selected}
          day={selected}
          accountId={accountId}
          accounts={accounts}
          onClose={() => go({ day: '' })}
        />
      ) : (
        <p class="muted small">Select a day to see its trades and write the daily journal.</p>
      )}
    </>
  );
}

function DayPanel(props: {
  day: string;
  accountId: string;
  accounts: Account[];
  onClose: () => void;
}) {
  const { day, accountId, accounts } = props;
  // Read by day (not from the month's notes): the selected day can lie outside the shown month.
  const entry = useLiveQuery(() => db.journal.get(day).then((e) => e ?? null), [day]);
  const trades = useLiveQuery(
    () =>
      db.trades
        .where('tradingDay')
        .equals(day)
        .filter((t) => !accountId || t.accountId === accountId)
        .sortBy('openTime'),
    [day, accountId],
  );
  const annotations = useLiveQuery(async () => {
    const ids = (trades ?? []).map((t) => t.id);
    return new Map((await db.annotations.bulkGet(ids)).flatMap((a) => (a ? [[a.tradeId, a]] : [])));
  }, [trades]);
  const withShots = useScreenshotTradeIds();
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const summary = dailySummaries(trades ?? [])[0];
  const currency =
    new Set((trades ?? []).map((t) => accountById.get(t.accountId)?.currency)).size === 1
      ? (accountById.get(trades![0]!.accountId)?.currency ?? 'USD')
      : 'USD';

  return (
    <>
      <div class="card">
        <div class="row">
          <h2 style={{ margin: 0 }}>{dayTitle.format(new Date(`${day}T12:00:00Z`))}</h2>
          <span class="spacer" />
          {summary && (
            <strong class={pnlClass(summary.netPnl)}>
              {formatMoney(summary.netPnl, currency, true)}
            </strong>
          )}
          <button aria-label="Close day" onClick={props.onClose}>
            ×
          </button>
        </div>
        <p class="muted small">
          Trades count on the trading day they were opened (futures: from 17:00 Chicago time the
          evening before).
          {summary
            ? ` ${summary.trades} closed ${summary.trades === 1 ? 'trade' : 'trades'}: ${summary.wins} won, ${summary.losses} lost.`
            : ''}
        </p>
        {trades && trades.length > 0 ? (
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr>
                  <th>Time</th>
                  {!accountId && <th>Account</th>}
                  <th>Symbol</th>
                  <th>Side</th>
                  <th class="num">Entry</th>
                  <th class="num">Exit</th>
                  <th class="num">Net P&L</th>
                  <th>Setup / tags</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((t: StoredTrade) => {
                  const acc = accountById.get(t.accountId);
                  const note = annotations?.get(t.id);
                  return (
                    <tr
                      key={t.id}
                      class="link"
                      onClick={(e) => {
                        if (!(e.target instanceof HTMLAnchorElement))
                          navigate('trade', { id: t.id });
                      }}
                    >
                      <td>{formatTime(t.openTime)}</td>
                      {!accountId && <td>{acc?.name ?? '—'}</td>}
                      <td>
                        <a href={href('trade', { id: t.id })}>{t.symbol}</a>
                      </td>
                      <td>
                        <span class={`side-badge ${t.direction}`}>{t.direction}</span>
                      </td>
                      <td class="num">{formatPrice(t.avgEntry)}</td>
                      <td class="num">{formatPrice(t.avgExit)}</td>
                      <td class={`num ${pnlClass(t.netPnl)}`}>
                        {t.status === 'open' ? (
                          <span class="badge">open</span>
                        ) : (
                          formatMoney(t.netPnl, acc?.currency, true)
                        )}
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
        ) : (
          trades && <p class="muted">No trades on this day.</p>
        )}
        <p>
          <a
            class="btn"
            href={href('add-trade', accountId ? { date: day, account: accountId } : { date: day })}
          >
            + Add trade on this day
          </a>
        </p>
      </div>
      {entry !== undefined && <DailyJournal day={day} entry={entry ?? undefined} />}
      <Screenshots target={{ day }} title="Day screenshots" />
    </>
  );
}

const AUTOSAVE_MS = 600;

function DailyJournal({ day, entry }: { day: string; entry: JournalEntry | undefined }) {
  const [draft, setDraft] = useState({
    preSession: entry?.preSession ?? '',
    postSession: entry?.postSession ?? '',
  });
  const [status, setStatus] = useState<'saved' | 'pending' | 'error'>('saved');
  const latest = useRef(draft);
  const timer = useRef<number | undefined>(undefined);

  const save = (d: typeof draft) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    saveJournalEntry(db, day, d).then(
      () => {
        if (latest.current === d) setStatus('saved');
      },
      (error: unknown) => {
        console.error('Saving the journal failed', error);
        setStatus('error');
      },
    );
  };
  const update = (patch: Partial<typeof draft>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    setStatus('pending');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save(next), AUTOSAVE_MS);
  };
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
        <h2>Daily journal</h2>
        <span class="spacer" />
        <span class={`small ${status === 'error' ? 'loss' : 'muted'}`} aria-live="polite">
          {status === 'saved' ? 'Saved' : status === 'pending' ? 'Saving…' : 'Not saved'}
        </span>
      </div>
      <div class="form">
        <label class="field wide">
          <span>Pre-session plan</span>
          <textarea
            rows={4}
            value={draft.preSession}
            placeholder="Bias, key levels, news, max loss for today, what you will and won't trade…"
            onInput={(e) => update({ preSession: e.currentTarget.value })}
          />
        </label>
        <label class="field wide">
          <span>Post-session review</span>
          <textarea
            rows={4}
            value={draft.postSession}
            placeholder="Did you follow the plan? Mistakes, emotions, what went well, one thing to improve…"
            onInput={(e) => update({ postSession: e.currentTarget.value })}
          />
        </label>
      </div>
    </div>
  );
}
