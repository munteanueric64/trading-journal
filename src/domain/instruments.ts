import type { InstrumentSpec } from './types';

/**
 * Default futures specifications (CME Group contract specs). Editable by the user in Settings;
 * always verify against your broker/exchange, specifications can change.
 */
export const DEFAULT_INSTRUMENTS: readonly InstrumentSpec[] = [
  // Equity index
  {
    root: 'ES',
    name: 'E-mini S&P 500',
    exchange: 'CME',
    pointValue: 50,
    tickSize: 0.25,
    currency: 'USD',
  },
  {
    root: 'MES',
    name: 'Micro E-mini S&P 500',
    exchange: 'CME',
    pointValue: 5,
    tickSize: 0.25,
    currency: 'USD',
  },
  {
    root: 'NQ',
    name: 'E-mini Nasdaq-100',
    exchange: 'CME',
    pointValue: 20,
    tickSize: 0.25,
    currency: 'USD',
  },
  {
    root: 'MNQ',
    name: 'Micro E-mini Nasdaq-100',
    exchange: 'CME',
    pointValue: 2,
    tickSize: 0.25,
    currency: 'USD',
  },
  { root: 'YM', name: 'E-mini Dow', exchange: 'CBOT', pointValue: 5, tickSize: 1, currency: 'USD' },
  {
    root: 'MYM',
    name: 'Micro E-mini Dow',
    exchange: 'CBOT',
    pointValue: 0.5,
    tickSize: 1,
    currency: 'USD',
  },
  {
    root: 'RTY',
    name: 'E-mini Russell 2000',
    exchange: 'CME',
    pointValue: 50,
    tickSize: 0.1,
    currency: 'USD',
  },
  {
    root: 'M2K',
    name: 'Micro E-mini Russell 2000',
    exchange: 'CME',
    pointValue: 5,
    tickSize: 0.1,
    currency: 'USD',
  },
  // Energy
  {
    root: 'CL',
    name: 'Crude Oil',
    exchange: 'NYMEX',
    pointValue: 1000,
    tickSize: 0.01,
    currency: 'USD',
  },
  {
    root: 'MCL',
    name: 'Micro Crude Oil',
    exchange: 'NYMEX',
    pointValue: 100,
    tickSize: 0.01,
    currency: 'USD',
  },
  {
    root: 'NG',
    name: 'Natural Gas',
    exchange: 'NYMEX',
    pointValue: 10000,
    tickSize: 0.001,
    currency: 'USD',
  },
  // Metals
  { root: 'GC', name: 'Gold', exchange: 'COMEX', pointValue: 100, tickSize: 0.1, currency: 'USD' },
  {
    root: 'MGC',
    name: 'Micro Gold',
    exchange: 'COMEX',
    pointValue: 10,
    tickSize: 0.1,
    currency: 'USD',
  },
  {
    root: 'SI',
    name: 'Silver',
    exchange: 'COMEX',
    pointValue: 5000,
    tickSize: 0.005,
    currency: 'USD',
  },
  {
    root: 'SIL',
    name: 'Micro Silver (1,000 oz)',
    exchange: 'COMEX',
    pointValue: 1000,
    tickSize: 0.005,
    currency: 'USD',
  },
  // FX
  {
    root: '6E',
    name: 'Euro FX',
    exchange: 'CME',
    pointValue: 125000,
    tickSize: 0.00005,
    currency: 'USD',
  },
  {
    root: 'M6E',
    name: 'Micro EUR/USD',
    exchange: 'CME',
    pointValue: 12500,
    tickSize: 0.0001,
    currency: 'USD',
  },
  // Rates
  {
    root: 'ZN',
    name: '10-Year T-Note',
    exchange: 'CBOT',
    pointValue: 1000,
    tickSize: 1 / 64,
    currency: 'USD',
  },
  {
    root: 'ZB',
    name: 'U.S. Treasury Bond',
    exchange: 'CBOT',
    pointValue: 1000,
    tickSize: 1 / 32,
    currency: 'USD',
  },
];

const MONTH_CODES = 'FGHJKMNQUVXZ';

/**
 * Extracts the product root from a futures contract symbol.
 *
 * Supported forms: `MNQZ6`, `MNQZ26`, `MNQZ2026`, `/MNQZ6`, `MNQ 12-26`, `MNQ DEC26`, or a bare root.
 * `knownRoots` disambiguates (the longest known root wins). When nothing matches, the cleaned
 * symbol is returned unchanged (CFDs/FX such as `EURUSD`).
 */
export function parseRoot(symbol: string, knownRoots: Iterable<string>): string {
  const roots = new Set(Array.from(knownRoots, (r) => r.toUpperCase()));
  const cleaned = symbol.trim().toUpperCase().replace(/^\//, '');
  if (roots.has(cleaned)) return cleaned;

  const firstToken = cleaned.split(/[\s.:-]+/)[0] ?? cleaned;
  if (firstToken !== cleaned && roots.has(firstToken)) return firstToken;

  const match = /^([A-Z0-9]+?)([A-Z])(\d{1,4})$/.exec(cleaned);
  if (match) {
    const [, candidate = '', month = ''] = match;
    if (MONTH_CODES.includes(month) && roots.has(candidate)) return candidate;
  }

  // Fallback: longest known root that prefixes the symbol and is followed by a month code.
  let best = '';
  for (const root of roots) {
    const rest = cleaned.slice(root.length);
    if (
      cleaned.startsWith(root) &&
      root.length > best.length &&
      /^[FGHJKMNQUVXZ]\d{1,4}$/.test(rest)
    ) {
      best = root;
    }
  }
  return best || cleaned;
}

export function buildSpecIndex(specs: readonly InstrumentSpec[]): Map<string, InstrumentSpec> {
  return new Map(specs.map((s) => [s.root.toUpperCase(), s]));
}
