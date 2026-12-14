import { describe, expect, it } from 'vitest';
import { dailySummaries, dayStats, type DayTrade } from './daily';

const t = (
  tradingDay: string,
  netPnl: number | null,
  status: 'open' | 'closed' = 'closed',
): DayTrade => ({
  tradingDay,
  netPnl,
  status,
});

describe('dailySummaries', () => {
  it('groups closed trades by trading day, oldest first', () => {
    const days = dailySummaries([
      t('2026-12-10', 30.1),
      t('2026-12-09', -20),
      t('2026-12-10', 0.2),
      t('2026-12-10', -10),
      t('2026-12-09', 0),
      t('2026-12-11', 50, 'open'),
      t('2026-12-11', null),
    ]);
    expect(days).toEqual([
      { day: '2026-12-09', netPnl: -20, trades: 2, wins: 0, losses: 1 },
      { day: '2026-12-10', netPnl: 20.3, trades: 3, wins: 2, losses: 1 },
    ]);
  });
});

describe('dayStats', () => {
  it('counts green and red days and finds the extremes', () => {
    const days = dailySummaries([
      t('2026-12-07', 100),
      t('2026-12-08', -40),
      t('2026-12-09', 0),
      t('2026-12-10', 25),
      t('2026-12-11', -60),
    ]);
    const s = dayStats(days);
    expect(s).toMatchObject({ days: 5, greenDays: 2, redDays: 2, greenRate: 0.5, avgDay: 5 });
    expect(s.bestDay?.day).toBe('2026-12-07');
    expect(s.worstDay?.day).toBe('2026-12-11');
  });
  it('handles no days', () => {
    expect(dayStats([])).toEqual({ days: 0, greenDays: 0, redDays: 0, greenRate: 0, avgDay: 0 });
  });
});
