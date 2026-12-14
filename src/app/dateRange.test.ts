import { describe, expect, it } from 'vitest';
import { addDays, inRange, localToday, presetRange } from './dateRange';

describe('date ranges', () => {
  it('adds days across months and leap years', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('computes presets, inclusive of today', () => {
    expect(presetRange('mtd', '2026-12-14')).toEqual({ from: '2026-12-01', to: '2026-12-14' });
    expect(presetRange('ytd', '2026-12-14')).toEqual({ from: '2026-01-01', to: '2026-12-14' });
    expect(presetRange('30d', '2026-12-14')).toEqual({ from: '2026-11-15', to: '2026-12-14' });
    expect(presetRange('90d', '2026-12-14')).toEqual({ from: '2026-09-16', to: '2026-12-14' });
    expect(presetRange('all', '2026-12-14')).toEqual({ from: '', to: '' });
  });
  it('checks membership with open ends', () => {
    expect(inRange('2026-12-01', { from: '2026-12-01', to: '' })).toBe(true);
    expect(inRange('2026-11-30', { from: '2026-12-01', to: '' })).toBe(false);
    expect(inRange('2027-01-01', { from: '', to: '2026-12-31' })).toBe(false);
  });
  it('gives the local date in a timezone', () => {
    // 2026-12-14 23:30 UTC is already the 15th in Bucharest (UTC+2).
    const t = Date.UTC(2026, 11, 14, 23, 30);
    expect(localToday(t, 'UTC')).toBe('2026-12-14');
    expect(localToday(t, 'Europe/Bucharest')).toBe('2026-12-15');
  });
});
