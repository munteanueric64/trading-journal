import { describe, expect, it } from 'vitest';
import { DEFAULT_INSTRUMENTS, buildSpecIndex, parseRoot } from './instruments';

const roots = DEFAULT_INSTRUMENTS.map((s) => s.root);

describe('parseRoot', () => {
  it.each([
    ['MNQZ6', 'MNQ'],
    ['MESZ6', 'MES'],
    ['ESU6', 'ES'],
    ['MNQZ26', 'MNQ'],
    ['MNQZ2026', 'MNQ'],
    ['/MNQZ6', 'MNQ'],
    ['mnqz6', 'MNQ'],
    ['MNQ 12-26', 'MNQ'],
    ['MNQ DEC26', 'MNQ'],
    ['6EZ6', '6E'],
    ['M6EZ6', 'M6E'],
    ['M2KZ6', 'M2K'],
    ['SILH7', 'SIL'],
    ['SIH7', 'SI'],
    ['MCLF7', 'MCL'],
    ['CLF7', 'CL'],
    ['ES', 'ES'],
  ])('%s → %s', (symbol, expected) => {
    expect(parseRoot(symbol, roots)).toBe(expected);
  });

  it('prefers the longest known root (MES over ES, MNQ over NQ)', () => {
    expect(parseRoot('MESH7', roots)).toBe('MES');
    expect(parseRoot('NQH7', roots)).toBe('NQ');
  });

  it('returns CFD/FX symbols unchanged', () => {
    expect(parseRoot('EURUSD', roots)).toBe('EURUSD');
    expect(parseRoot('NAS100', roots)).toBe('NAS100');
    expect(parseRoot('DAX40', roots)).toBe('DAX40');
  });

  it('does not treat an unknown prefix as a root', () => {
    expect(parseRoot('XYZZ6', roots)).toBe('XYZZ6');
  });
});

describe('DEFAULT_INSTRUMENTS', () => {
  const index = buildSpecIndex(DEFAULT_INSTRUMENTS);

  it('has unique roots', () => {
    expect(index.size).toBe(DEFAULT_INSTRUMENTS.length);
  });

  it.each([
    ['ES', 12.5],
    ['MES', 1.25],
    ['NQ', 5],
    ['MNQ', 0.5],
    ['YM', 5],
    ['MYM', 0.5],
    ['RTY', 5],
    ['M2K', 0.5],
    ['CL', 10],
    ['MCL', 1],
    ['GC', 10],
    ['MGC', 1],
    ['6E', 6.25],
    ['ZN', 15.625],
    ['ZB', 31.25],
  ])('%s tick value is %d USD', (root, tickValue) => {
    const spec = index.get(root);
    expect(spec).toBeDefined();
    expect(spec!.pointValue * spec!.tickSize).toBeCloseTo(tickValue, 6);
  });
});
