import { parseRoot } from '../domain/instruments';
import type { Side } from '../domain/types';
import type { ImportedFill } from '../db/repository';
import { decodeText, parseCsv } from './shared/csv';
import { zonedTimeToUtc } from './shared/time';
import {
  ImportError,
  type ImportFile,
  type ImportOptions,
  type Importer,
  type ParsedAccount,
  type ParsedImport,
} from './types';

export type DateOrder = 'ymd' | 'mdy' | 'dmy' | 'epoch-s' | 'epoch-ms';

/** How the columns of a CSV map to executions. Columns are referenced by header name. */
export interface CsvMapping {
  delimiter: 'auto' | ',' | ';' | '\t';
  /** Lines to skip before the header row. */
  skipRows: number;
  columns: {
    /** Date and time, or only the date when `timeOfDay` is set. */
    time: string;
    /** Optional separate time-of-day column. */
    timeOfDay?: string;
    symbol: string;
    /** Buy/sell column; without it the quantity sign gives the side (positive = buy). */
    side?: string;
    qty: string;
    price: string;
    commission?: string;
    fees?: string;
    /** Unique execution id, used to skip duplicates on re-import. */
    id?: string;
    account?: string;
  };
  dateOrder: DateOrder;
  /** IANA timezone for times without a UTC offset. */
  timezone: string;
  decimal: '.' | ',';
  /** Values of the side column meaning buy / sell (case-insensitive). */
  buyValues: string[];
  sellValues: string[];
  /** Account name used when there is no account column. */
  accountName: string;
}

export const DEFAULT_BUY_VALUES = ['buy', 'b', 'bot', 'bought', 'long'];
export const DEFAULT_SELL_VALUES = ['sell', 's', 'sld', 'sold', 'short'];

const SYNONYMS: Record<keyof CsvMapping['columns'], string[]> = {
  time: [
    'time',
    'date/time',
    'datetime',
    'date time',
    'timestamp',
    'fill time',
    'exec time',
    'date',
  ],
  timeOfDay: [],
  symbol: ['symbol', 'instrument', 'contract', 'ticker', 'product', 'market'],
  side: ['side', 'action', 'b/s', 'buy/sell', 'direction', 'type'],
  qty: ['quantity', 'qty', 'size', 'volume', 'contracts', 'lots', 'filled qty', 'filled'],
  price: ['price', 'fill price', 'avg price', 'avg fill price', 'execution price', 'exec price'],
  commission: ['commission', 'commissions', 'comm', 'fee', 'fees'],
  fees: ['exchange fees', 'exchange fee', 'other fees', 'nfa fee', 'clearing fee'],
  id: ['fill id', 'execution id', 'exec id', 'trade id', 'id', 'order id', 'ticket'],
  account: ['account', 'account id', 'account number', 'acct'],
};

/** Splits the file into rows using the mapping's delimiter and skipped lines. */
export function readRows(text: string, mapping: Pick<CsvMapping, 'delimiter' | 'skipRows'>) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n|\r/);
  const body = lines.slice(mapping.skipRows).join('\n');
  return parseCsv(body, mapping.delimiter === 'auto' ? undefined : mapping.delimiter);
}

/** Suggests a mapping from header names; unknown columns stay empty. */
export function guessMapping(header: readonly string[], timezone: string): CsvMapping {
  const lower = header.map((h) => h.trim().toLowerCase());
  const used = new Set<number>();
  const find = (names: readonly string[]): string | undefined => {
    for (const n of names) {
      const i = lower.findIndex((h, j) => h === n && !used.has(j));
      if (i >= 0) {
        used.add(i);
        return header[i]!.trim();
      }
    }
    return undefined;
  };
  // Order matters: specific names first, so "fees" is not taken as the commission and "date"
  // stays available as the date column of a separate date + time pair.
  const fees = find(SYNONYMS.fees);
  const commission = find(SYNONYMS.commission);
  const id = find(SYNONYMS.id);
  const account = find(SYNONYMS.account);
  const symbol = find(SYNONYMS.symbol);
  const side = find(SYNONYMS.side);
  const qty = find(SYNONYMS.qty);
  const price = find(SYNONYMS.price);
  let time = find(SYNONYMS.time.filter((n) => n !== 'date' && n !== 'time'));
  let timeOfDay: string | undefined;
  if (!time) {
    const date = find(['date', 'trade date']);
    const clock = find(['time']);
    if (date && clock) {
      time = date;
      timeOfDay = clock;
    } else time = date ?? clock;
  }

  const columns: CsvMapping['columns'] = {
    time: time ?? '',
    symbol: symbol ?? '',
    qty: qty ?? '',
    price: price ?? '',
  };
  if (timeOfDay) columns.timeOfDay = timeOfDay;
  if (side) columns.side = side;
  if (commission) columns.commission = commission;
  if (fees) columns.fees = fees;
  if (id) columns.id = id;
  if (account) columns.account = account;
  return {
    delimiter: 'auto',
    skipRows: 0,
    columns,
    dateOrder: 'ymd',
    timezone,
    decimal: '.',
    buyValues: [...DEFAULT_BUY_VALUES],
    sellValues: [...DEFAULT_SELL_VALUES],
    accountName: 'CSV',
  };
}

/** Guesses the date order from sample values: a first part > 12 means day first, etc. */
export function guessDateOrder(samples: readonly string[]): DateOrder {
  let dayFirst = false;
  let monthFirst = false;
  for (const s of samples) {
    const t = s.trim();
    if (/^\d{12,13}$/.test(t)) return 'epoch-ms';
    if (/^\d{9,10}$/.test(t)) return 'epoch-s';
    if (/^\d{4}[-/.]/.test(t)) return 'ymd';
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(t);
    if (!m) continue;
    if (+m[1]! > 12) dayFirst = true;
    if (+m[2]! > 12) monthFirst = true;
    if (t[m[1]!.length] === '.') dayFirst = true; // 31.12.2026 is always day first
  }
  if (dayFirst && !monthFirst) return 'dmy';
  return monthFirst ? 'mdy' : dayFirst ? 'dmy' : 'mdy';
}

/** `,` when sample numbers look like `1.234,56` or `12,5`, otherwise `.`. */
export function guessDecimal(samples: readonly string[]): '.' | ',' {
  let comma = 0;
  let dot = 0;
  for (const s of samples) {
    const t = s.trim();
    if (/,\d{1,2}$/.test(t) || /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) comma++;
    else if (/\.\d+$/.test(t)) dot++;
  }
  return comma > dot ? ',' : '.';
}

const DATE_RE = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T]+(.*))?$/;
const TIME_RE =
  /^(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,6}))?)?\s*([AaPp][Mm])?\s*(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * Parses a timestamp in the given date order. Accepts `-`, `/` or `.` between date parts,
 * an optional time (`HH:mm[:ss[.fff]]`, optional AM/PM) and an optional UTC offset (`Z`,
 * `+02:00`, `+0200`). Without an offset the time is read in `timeZone`.
 */
export function parseGenericTime(
  text: string,
  order: DateOrder,
  timeZone: string,
  timeOfDay?: string,
): number {
  const value = text.trim();
  if (order === 'epoch-ms' || order === 'epoch-s') {
    const n = Number(value);
    if (!Number.isFinite(n) || value === '') throw new ImportError(`Invalid timestamp "${text}"`);
    return order === 'epoch-s' ? Math.round(n * 1000) : n;
  }
  const d = DATE_RE.exec(value);
  if (!d) throw new ImportError(`Unrecognized date "${text}"`);
  const [a, b, c] = [+d[1]!, +d[2]!, +d[3]!];
  let [year, month, day] = order === 'ymd' ? [a, b, c] : order === 'mdy' ? [c, a, b] : [c, b, a];
  if (year < 100) year += 2000;
  const clock = (timeOfDay ?? d[4] ?? '').trim();
  let hour = 0;
  let minute = 0;
  let second = 0;
  let ms = 0;
  let offset: string | undefined;
  if (clock) {
    const t = TIME_RE.exec(clock);
    if (!t) throw new ImportError(`Unrecognized time "${clock}"`);
    hour = +t[1]!;
    minute = +t[2]!;
    second = t[3] ? +t[3] : 0;
    ms = t[4] ? Math.round(Number(`0.${t[4]}`) * 1000) : 0;
    const ampm = t[5]?.toLowerCase();
    if (ampm) {
      if (hour < 1 || hour > 12) throw new ImportError(`Invalid time "${clock}"`);
      hour = (hour % 12) + (ampm === 'pm' ? 12 : 0);
    }
    offset = t[6];
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    month < 1 ||
    month > 12 ||
    check.getUTCDate() !== day ||
    check.getUTCMonth() !== month - 1 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new ImportError(`Invalid date "${text}" for the chosen date order`);
  }
  const parts = { year, month, day, hour, minute, second, ms };
  if (!offset) return zonedTimeToUtc(parts, timeZone);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  if (offset === 'Z') return wallAsUtc;
  const sign = offset.startsWith('-') ? -1 : 1;
  const digits = offset.slice(1).replace(':', '');
  return wallAsUtc - sign * (+digits.slice(0, 2) * 60 + +digits.slice(2)) * 60_000;
}

/**
 * Parses a number written with `.` or `,` as decimal separator; ignores currency symbols,
 * spaces and thousands separators; `(12.5)` is negative.
 */
export function parseLocaleNumber(text: string, decimal: '.' | ','): number {
  let t = text.trim();
  if (t === '') return NaN;
  const negative = /^\(.*\)$/.test(t);
  t = t.replace(/[()\s '$€£]|USD|EUR/g, '');
  t = decimal === ',' ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(t)) return NaN;
  const n = Number(t);
  return negative ? -Math.abs(n) : n;
}

/** Columns the mapping needs; returns the names missing from the header. */
export function missingColumns(mapping: CsvMapping, header: readonly string[]): string[] {
  const names = new Set(header.map((h) => h.trim().toLowerCase()));
  return Object.values(mapping.columns)
    .filter((c): c is string => !!c)
    .filter((c) => !names.has(c.trim().toLowerCase()));
}

export function parseGenericCsv(
  text: string,
  mapping: CsvMapping,
  options: Pick<ImportOptions, 'knownRoots'>,
): ParsedImport {
  const rows = readRows(text, mapping);
  const header = rows[0];
  if (!header) throw new ImportError('The file is empty');
  for (const key of ['time', 'symbol', 'qty', 'price'] as const) {
    if (!mapping.columns[key])
      throw new ImportError(`Choose the ${key === 'qty' ? 'quantity' : key} column`);
  }
  const missing = missingColumns(mapping, header);
  if (missing.length) throw new ImportError(`Columns not found in the file: ${missing.join(', ')}`);

  const lower = header.map((h) => h.trim().toLowerCase());
  const col = (name: string | undefined) => (name ? lower.indexOf(name.trim().toLowerCase()) : -1);
  const c = {
    time: col(mapping.columns.time),
    timeOfDay: col(mapping.columns.timeOfDay),
    symbol: col(mapping.columns.symbol),
    side: col(mapping.columns.side),
    qty: col(mapping.columns.qty),
    price: col(mapping.columns.price),
    commission: col(mapping.columns.commission),
    fees: col(mapping.columns.fees),
    id: col(mapping.columns.id),
    account: col(mapping.columns.account),
  };
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  const buy = new Set(mapping.buyValues.map((v) => v.trim().toLowerCase()).filter(Boolean));
  const sell = new Set(mapping.sellValues.map((v) => v.trim().toLowerCase()).filter(Boolean));
  const num = (r: string[], i: number, what: string, rowNo: number) => {
    const n = parseLocaleNumber(cell(r, i), mapping.decimal);
    if (!Number.isFinite(n)) throw new ImportError(`Row ${rowNo}: invalid ${what} "${cell(r, i)}"`);
    return n;
  };

  const warnings: string[] = [];
  const byAccount = new Map<string, ImportedFill[]>();
  const seenKeys = new Map<string, number>();
  const seenIds = new Set<string>();

  rows.slice(1).forEach((r, i) => {
    const rowNo = mapping.skipRows + i + 2;
    if (r.every((v) => v.trim() === '')) return;
    const symbol = cell(r, c.symbol);
    if (!symbol) throw new ImportError(`Row ${rowNo}: empty symbol`);
    let qty = num(r, c.qty, 'quantity', rowNo);
    let side: Side;
    if (c.side >= 0) {
      const v = cell(r, c.side).toLowerCase();
      if (buy.has(v)) side = 'buy';
      else if (sell.has(v)) side = 'sell';
      else
        throw new ImportError(
          `Row ${rowNo}: side "${cell(r, c.side)}" is neither a buy nor a sell value`,
        );
    } else {
      side = qty < 0 ? 'sell' : 'buy';
    }
    qty = Math.abs(qty);
    if (qty === 0) {
      warnings.push(`Row ${rowNo}: zero quantity, skipped`);
      return;
    }
    const price = num(r, c.price, 'price', rowNo);
    let time: number;
    try {
      time = parseGenericTime(
        cell(r, c.time),
        mapping.dateOrder,
        mapping.timezone,
        c.timeOfDay >= 0 ? cell(r, c.timeOfDay) : undefined,
      );
    } catch (e) {
      throw new ImportError(`Row ${rowNo}: ${(e as Error).message}`);
    }

    const commissionText = cell(r, c.commission);
    const commissionReported = c.commission >= 0 && commissionText !== '';
    const commission = commissionReported ? Math.abs(num(r, c.commission, 'commission', rowNo)) : 0;
    const fees =
      c.fees >= 0 && cell(r, c.fees) !== '' ? Math.abs(num(r, c.fees, 'fees', rowNo)) : 0;

    let externalId = cell(r, c.id);
    if (externalId) {
      if (seenIds.has(externalId)) {
        warnings.push(`Row ${rowNo}: execution id ${externalId} appears twice; the row is kept`);
        externalId = `${externalId}#${rowNo}`;
      }
      seenIds.add(externalId);
    } else {
      const key = `${time}|${symbol}|${side}|${qty}|${price}`;
      const occurrence = (seenKeys.get(key) ?? 0) + 1;
      seenKeys.set(key, occurrence);
      externalId = `${key}|${occurrence}`;
    }

    const fill: ImportedFill = {
      source: 'generic-csv',
      externalId,
      symbol,
      root: parseRoot(symbol, options.knownRoots),
      side,
      qty,
      price,
      time,
      commission,
      commissionReported,
      fees,
      seq: i,
    };
    const account = (c.account >= 0 && cell(r, c.account)) || mapping.accountName.trim() || 'CSV';
    const list = byAccount.get(account);
    if (list) list.push(fill);
    else byAccount.set(account, [fill]);
  });

  if (byAccount.size === 0) warnings.push('The file contains no executions');
  if (c.id < 0) {
    warnings.push(
      'No execution id column: duplicates are recognised by time, symbol, side, quantity and price',
    );
  }
  if ([...byAccount.values()].flat().some((f) => !f.commissionReported)) {
    warnings.push('Some rows have no commission; the account commission schedule will be applied');
  }
  const accounts: ParsedAccount[] = [...byAccount].map(([externalAccountId, fills]) => ({
    externalAccountId,
    fills,
    ledger: [],
    hints: { platform: 'other', currency: 'USD', pairing: 'fifo-flat' },
  }));
  return { source: 'generic-csv', accounts, warnings };
}

/** An importer bound to a mapping, so the import page can treat it like the built-in ones. */
export function genericCsvImporter(mapping: CsvMapping): Importer {
  return {
    source: 'generic-csv',
    label: 'CSV (column mapping)',
    detect: () => false,
    parse: (file: ImportFile, options: ImportOptions) =>
      parseGenericCsv(decodeText(file.bytes), mapping, options),
  };
}

export interface CsvPreset {
  id: string;
  name: string;
  mapping: CsvMapping;
}

export const CSV_PRESETS_KEY = 'csvPresets';

/** The first preset whose columns all exist in the header (presets saved later win). */
export function findPreset(presets: readonly CsvPreset[], text: string): CsvPreset | undefined {
  return [...presets].reverse().find((p) => {
    const header = readRows(
      text
        .split(/\r?\n/)
        .slice(0, p.mapping.skipRows + 2)
        .join('\n'),
      p.mapping,
    )[0];
    return !!header && missingColumns(p.mapping, header).length === 0;
  });
}
