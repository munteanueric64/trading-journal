import { describe, expect, it } from 'vitest';
import { offsetMs, zonedTimeToUtc } from './time';

describe('zonedTimeToUtc', () => {
  it('converts Bucharest winter (UTC+2) and summer (UTC+3) times', () => {
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 12, day: 8, hour: 12, minute: 35, second: 4 },
        'Europe/Bucharest',
      ),
    ).toBe(Date.parse('2026-12-08T10:35:04Z'));
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 9, day: 28, hour: 17, minute: 6, second: 32 },
        'Europe/Bucharest',
      ),
    ).toBe(Date.parse('2026-09-28T14:06:32Z'));
  });

  it('handles New York and UTC', () => {
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 7, day: 1, hour: 9, minute: 30, second: 0 },
        'America/New_York',
      ),
    ).toBe(Date.parse('2026-07-01T13:30:00Z'));
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 7, day: 1, hour: 9, minute: 30, second: 0, ms: 250 },
        'UTC',
      ),
    ).toBe(Date.parse('2026-07-01T09:30:00.250Z'));
  });

  it('picks the first occurrence of an ambiguous fall-back time', () => {
    // 2026-10-25 03:30 happens twice in Europe/Bucharest (EEST then EET)
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 10, day: 25, hour: 3, minute: 30, second: 0 },
        'Europe/Bucharest',
      ),
    ).toBe(Date.parse('2026-10-25T00:30:00Z'));
  });
});

describe('zonedTimeToUtc – DST gap', () => {
  it('interprets a non-existent spring-forward time with the previous offset', () => {
    // 2026-03-29 03:30 does not exist in Europe/Bucharest (clocks jump 03:00 → 04:00)
    expect(
      zonedTimeToUtc(
        { year: 2026, month: 3, day: 29, hour: 3, minute: 30, second: 0 },
        'Europe/Bucharest',
      ),
    ).toBe(Date.parse('2026-03-29T01:30:00Z'));
  });
});

describe('offsetMs', () => {
  it('returns the zone offset at an instant', () => {
    expect(offsetMs(Date.parse('2026-01-15T12:00:00Z'), 'Europe/Bucharest')).toBe(2 * 3600_000);
    expect(offsetMs(Date.parse('2026-07-15T12:00:00Z'), 'Europe/Bucharest')).toBe(3 * 3600_000);
  });
});
