import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  formatDuration,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
  formatR,
  pnlClass,
} from './format';

describe('format', () => {
  it('formats money, optionally signed', () => {
    expect(formatMoney(25661.25)).toBe('$25,661.25');
    expect(formatMoney(-13.8)).toBe('-$13.80');
    expect(formatMoney(5, 'USD', true)).toBe('+$5.00');
    expect(formatMoney(0, 'USD', true)).toBe('$0.00');
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney(10, 'EUR')).toBe('€10.00');
  });

  it('formats numbers and infinity', () => {
    expect(formatNumber(2.104468)).toBe('2.1');
    expect(formatNumber(Infinity)).toBe('∞');
    expect(formatPercent(0.5588)).toBe('55.9%');
  });

  it('formats date/time in a timezone', () => {
    expect(formatDateTime(Date.parse('2026-12-14T10:35:00Z'), 'Europe/Bucharest')).toBe(
      '14 Dec 2026, 12:35',
    );
  });

  it('formats durations', () => {
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(200_000)).toBe('3m 20s');
    expect(formatDuration(3_900_000)).toBe('1h 05m');
    expect(formatDuration(90_000_000)).toBe('1d 1h');
  });

  it('formats prices with sensible precision', () => {
    expect(formatPrice(21201.583333)).toBe('21,201.58');
    expect(formatPrice(1.098765)).toBe('1.09877');
    expect(formatPrice(undefined)).toBe('—');
  });

  it('maps P&L to classes', () => {
    expect(pnlClass(1)).toBe('profit');
    expect(pnlClass(-1)).toBe('loss');
    expect(pnlClass(0)).toBe('');
  });
  it('formats R-multiples', () => {
    expect(formatR(1.486)).toBe('+1.49R');
    expect(formatR(-0.5)).toBe('−0.5R');
    expect(formatR(0)).toBe('0R');
    expect(formatR(undefined)).toBe('—');
  });
});
