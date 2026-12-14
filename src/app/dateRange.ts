export type RangePreset = 'all' | 'mtd' | '30d' | '90d' | 'ytd' | 'custom';

export const RANGE_PRESETS: readonly { id: RangePreset; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: 'mtd', label: 'This month' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'ytd', label: 'This year' },
  { id: 'custom', label: 'Custom' },
];

export interface DayRange {
  /** Inclusive `YYYY-MM-DD`, empty = open. */
  from: string;
  to: string;
}

/** `YYYY-MM-DD` of a date shifted by whole days (calendar arithmetic, no timezone). */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Inclusive day range of a preset, relative to `today` (`YYYY-MM-DD`). */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, today: string): DayRange {
  switch (preset) {
    case 'all':
      return { from: '', to: '' };
    case 'mtd':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'ytd':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case '90d':
      return { from: addDays(today, -89), to: today };
  }
}

export function inRange(day: string, range: DayRange): boolean {
  return (!range.from || day >= range.from) && (!range.to || day <= range.to);
}

/** Today's date `YYYY-MM-DD` in the given (default: browser) timezone. */
export function localToday(now = Date.now(), timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(now);
}
