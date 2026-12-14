import { useState } from 'preact/hooks';
import type { Unit } from '../../app/dashboard';
import { addMonths, monthGrid } from '../../domain/calendar';
import type { DaySummary } from '../../domain/daily';
import { roundMoney } from '../../domain/money';
import { Icon } from '../icons';
import { formatPercent, formatR, pnlClass } from '../format';
import { navigate } from '../router';

const monthTitle = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function cellValue(value: number, unit: Unit, currency: string, short = false): string {
  if (unit === 'R') return formatR(value);
  if (short) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      signDisplay: 'exceptZero',
      notation: 'compact',
      maximumFractionDigits: Math.abs(value) >= 1000 ? 1 : 0,
    }).format(value);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    signDisplay: 'exceptZero',
    notation: Math.abs(value) >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2,
  }).format(value);
}

/** Month grid of daily results with a week total column; a click opens the day. */
export function MiniCalendar(props: {
  days: readonly DaySummary[];
  unit: Unit;
  currency: string;
  today: string;
  initialMonth: string;
}) {
  const { unit, currency, today } = props;
  const [month, setMonth] = useState(props.initialMonth);
  const byDay = new Map(props.days.map((d) => [d.day, d]));
  const weeks = monthGrid(month);
  const monthTotal = roundMoney(
    props.days.filter((d) => d.day.startsWith(month)).reduce((a, d) => a + d.netPnl, 0),
  );

  return (
    <div class="card mini-cal">
      <div class="row">
        <button
          type="button"
          class="icon-button"
          aria-label="Previous month"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <Icon name="chevronLeft" size={16} />
        </button>
        <h2 class="mini-cal-title">{monthTitle.format(new Date(`${month}-15T00:00:00Z`))}</h2>
        <button
          type="button"
          class="icon-button"
          aria-label="Next month"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <Icon name="chevronRight" size={16} />
        </button>
        <span class="spacer" />
        <span class="small muted">Month</span>
        <strong class={pnlClass(monthTotal)}>{cellValue(monthTotal, unit, currency)}</strong>
      </div>
      <div class="mc-grid" role="grid" aria-label="Daily results">
        <div class="mc-row mc-head" role="row">
          {WEEKDAYS.map((d) => (
            <div key={d} role="columnheader">
              {d}
            </div>
          ))}
          <div role="columnheader">Week</div>
        </div>
        {weeks.map((week, i) => {
          const inWeek = week.flatMap((d) => byDay.get(d) ?? []);
          const total = roundMoney(inWeek.reduce((a, d) => a + d.netPnl, 0));
          return (
            <div class="mc-row" role="row" key={week[0]}>
              {week.map((day) => {
                const s = byDay.get(day);
                const outside = !day.startsWith(month);
                const cls = [
                  'mc-day',
                  outside ? 'outside' : '',
                  s ? (s.netPnl > 0 ? 'win' : s.netPnl < 0 ? 'lose' : 'flat') : '',
                  day === today ? 'today' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const label = s
                  ? `${day}: ${cellValue(s.netPnl, unit, currency)}, ${s.trades} trades`
                  : day;
                return (
                  <button
                    key={day}
                    type="button"
                    role="gridcell"
                    class={cls}
                    aria-label={label}
                    onClick={() => navigate('calendar', { day })}
                  >
                    <span class="mc-date">{Number(day.slice(8))}</span>
                    {s && !outside && (
                      <>
                        <span class={`mc-value ${pnlClass(s.netPnl)}`}>
                          <span class="mc-full">{cellValue(s.netPnl, unit, currency)}</span>
                          <span class="mc-short">{cellValue(s.netPnl, unit, currency, true)}</span>
                        </span>
                        <span class="mc-meta">
                          {s.trades} {s.trades === 1 ? 'trade' : 'trades'} ·{' '}
                          {formatPercent(s.wins / s.trades, 0)}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
              <div class="mc-week" role="gridcell">
                <span class="mc-meta">Week {i + 1}</span>
                <span class={`mc-value ${pnlClass(total)}`}>
                  <span class="mc-full">{cellValue(total, unit, currency)}</span>
                  <span class="mc-short">{cellValue(total, unit, currency, true)}</span>
                </span>
                <span class="mc-meta">
                  {inWeek.length} {inWeek.length === 1 ? 'day' : 'days'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
