/**
 * Converts a wall-clock time in an IANA timezone to UTC epoch ms (DST aware).
 * For ambiguous times (DST fall-back) the first occurrence is used; times inside a DST gap
 * (spring-forward) are interpreted with the offset in effect before the change.
 */
export function zonedTimeToUtc(
  parts: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
    ms?: number;
  },
  timeZone: string,
): number {
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.ms ?? 0,
  );
  // The zone offset can only be one of the offsets in effect a day before or after.
  const DAY = 86_400_000;
  const offsets = [...new Set([offsetMs(asUtc - DAY, timeZone), offsetMs(asUtc + DAY, timeZone)])];
  const valid = offsets.map((o) => asUtc - o).filter((t) => offsetMs(t, timeZone) === asUtc - t);
  if (valid.length > 0) return Math.min(...valid);
  // Wall time inside a DST gap (does not exist): interpret it with the offset before the change.
  return asUtc - offsetMs(asUtc - DAY, timeZone);
}

const dtf = new Map<string, Intl.DateTimeFormat>();

/** Offset of `timeZone` from UTC at the given instant, in ms (e.g. +2h for Europe/Bucharest in winter). */
export function offsetMs(instant: number, timeZone: string): number {
  let f = dtf.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    dtf.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return wall - Math.floor(instant / 1000) * 1000;
}

/** Throws if the timezone is not a valid IANA name. */
export function assertTimeZone(timeZone: string): void {
  new Intl.DateTimeFormat('en-US', { timeZone });
}
