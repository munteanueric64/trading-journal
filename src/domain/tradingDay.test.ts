import { describe, expect, it } from 'vitest';
import { tradingDay } from './tradingDay';

const utc = (iso: string) => Date.parse(iso);

describe('tradingDay (CME, 17:00 America/Chicago rollover)', () => {
  it('assigns regular-hours trades to the same calendar day', () => {
    // 2026-09-15 18:39 +03:00 = 10:39 CDT
    expect(tradingDay(utc('2026-09-15T15:39:18Z'))).toBe('2026-09-15');
  });

  it('assigns evening trades after 17:00 CT to the next day', () => {
    // 2026-09-15 17:30 CDT = 22:30 UTC
    expect(tradingDay(utc('2026-09-15T22:30:00Z'))).toBe('2026-09-16');
  });

  it('assigns Sunday evening session to Monday', () => {
    // Sunday 2026-11-22 18:00 CST = Monday 00:00 UTC
    expect(tradingDay(utc('2026-11-23T00:00:00Z'))).toBe('2026-11-23');
  });

  it('handles the US DST change (CST in winter)', () => {
    // 2026-11-24 16:59 CST = 22:59 UTC → same day; 17:00 CST = 23:00 UTC → next day
    expect(tradingDay(utc('2026-11-24T22:59:59Z'))).toBe('2026-11-24');
    expect(tradingDay(utc('2026-11-24T23:00:00Z'))).toBe('2026-11-25');
  });

  it('uses a plain calendar day with rolloverHour 0', () => {
    const opts = { timeZone: 'Europe/Bucharest', rolloverHour: 0 };
    expect(tradingDay(utc('2026-12-08T22:30:00Z'), opts)).toBe('2026-12-09');
    expect(tradingDay(utc('2026-12-08T21:30:00Z'), opts)).toBe('2026-12-08');
  });
});
