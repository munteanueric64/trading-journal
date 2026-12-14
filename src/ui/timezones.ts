/** Timezones offered for timestamps without a UTC offset. */
export const TIMEZONES = [
  'Europe/Athens',
  'Europe/Bucharest',
  'Europe/London',
  'Europe/Berlin',
  'UTC',
  'America/New_York',
  'America/Chicago',
];

export function timezoneLabel(tz: string): string {
  return tz === 'Europe/Athens' ? 'Europe/Athens (UTC+2 / +3)' : tz;
}

/** The browser's timezone. */
export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
