import { describe, expect, it } from 'vitest';
import { addMonths, isDay, isMonth, monthGrid } from './calendar';

describe('calendar', () => {
  it('shifts months across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-05', -17)).toBe('2024-12');
  });

  it('builds Monday-first weeks covering the month', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const weeks = monthGrid('2026-12');
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(weeks[4]![3]).toBe('2026-12-31');
    expect(weeks[4]![6]).toBe('2027-01-03');
  });

  it('handles a month starting on Monday and February', () => {
    // February 2027 starts on a Monday and has exactly four weeks.
    const weeks = monthGrid('2027-02');
    expect(weeks).toHaveLength(4);
    expect(weeks[0]![0]).toBe('2027-02-01');
    expect(weeks[3]![6]).toBe('2027-02-28');
    // March 2026 starts on Sunday → six weeks.
    expect(monthGrid('2026-03')).toHaveLength(6);
  });

  it('validates month and day strings', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(isDay('2026-02-29')).toBe(false);
    expect(isDay('2028-02-29')).toBe(true);
    expect(isDay('2026-12-1')).toBe(false);
  });
});
