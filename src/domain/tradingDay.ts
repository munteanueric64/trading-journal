/**
 * Trading-day assignment.
 *
 * CME futures: the session that opens at 17:00 Chicago time belongs to the next calendar day
 * (Sunday 18:00 CT → Monday). Use `rolloverHour: 0` for a plain calendar day.
 */
export interface TradingDayOptions {
  timeZone: string;
  rolloverHour: number;
}

export const CME_TRADING_DAY: TradingDayOptions = { timeZone: 'America/Chicago', rolloverHour: 17 };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Returns the trading day as `YYYY-MM-DD`. */
export function tradingDay(timeMs: number, options: TradingDayOptions = CME_TRADING_DAY): string {
  const parts = formatterFor(options.timeZone).formatToParts(new Date(timeMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');
  // Work on a UTC date so adding a day never crosses a DST boundary.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (options.rolloverHour > 0 && hour >= options.rolloverHour)
    date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
