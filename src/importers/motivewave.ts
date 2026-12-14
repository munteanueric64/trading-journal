import { parseRoot } from '../domain/instruments';
import type { Side } from '../domain/types';
import type { ImportedFill } from '../db/repository';
import { decodeText, headerIndex, parseCsv } from './shared/csv';
import { zonedTimeToUtc } from './shared/time';
import {
  ImportError,
  type ImportFile,
  type ImportOptions,
  type Importer,
  type ParsedAccount,
  type ParsedImport,
} from './types';

const REQUIRED = ['Account', 'Symbol', 'Time', 'Action', 'Quantity', 'Price'] as const;

const TIME_RE =
  /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?\s*(?:([+-])(\d{2}):?(\d{2})|Z)?$/;

/**
 * Parses MotiveWave timestamps such as `09/15/2026 18:39:18.876+0300` (month/day/year).
 * Without an offset the time is interpreted in `fallbackTimeZone`.
 */
export function parseMotiveWaveTime(value: string, fallbackTimeZone?: string): number {
  const m = TIME_RE.exec(value.trim());
  if (!m) throw new ImportError(`Unrecognized time format: "${value}"`);
  const [, mo, d, y, h, mi, s, ms = '0', sign, oh, om] = m;
  const parts = {
    year: +y!,
    month: +mo!,
    day: +d!,
    hour: +h!,
    minute: +mi!,
    second: +s!,
    ms: +ms.padEnd(3, '0'),
  };
  if (parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) {
    throw new ImportError(`Invalid date: "${value}"`);
  }
  const wallAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.ms,
  );
  if (sign) {
    const offset = (+oh! * 60 + +om!) * 60_000 * (sign === '+' ? 1 : -1);
    return wallAsUtc - offset;
  }
  if (value.trim().endsWith('Z')) return wallAsUtc;
  if (!fallbackTimeZone)
    throw new ImportError(`Time "${value}" has no UTC offset; set the account timezone`);
  return zonedTimeToUtc(parts, fallbackTimeZone);
}

function parseSide(value: string): Side {
  const v = value.trim().toUpperCase();
  if (v === 'BOT' || v === 'BUY' || v === 'B') return 'buy';
  if (v === 'SLD' || v === 'SELL' || v === 'S') return 'sell';
  throw new ImportError(`Unknown action "${value}"`);
}

function parseNumber(value: string, what: string, row: number): number {
  const n = Number(value.trim().replace(/,/g, ''));
  if (!Number.isFinite(n)) throw new ImportError(`Row ${row}: invalid ${what} "${value}"`);
  return n;
}

function looksLikeMotiveWave(header: readonly string[]): boolean {
  const idx = headerIndex(header);
  return REQUIRED.every((c) => idx(c) >= 0) && (idx('Fill Id') >= 0 || idx('Ticket') >= 0);
}

export const motiveWaveImporter: Importer = {
  source: 'motivewave-csv',
  label: 'MotiveWave executions (CSV)',

  detect(file: ImportFile): boolean {
    if (!/\.csv$/i.test(file.name)) return false;
    const header = parseCsv(decodeText(file.bytes.subarray(0, 2048)))[0] ?? [];
    return looksLikeMotiveWave(header);
  },

  parse(file: ImportFile, options: ImportOptions): ParsedImport {
    const rows = parseCsv(decodeText(file.bytes));
    const header = rows[0];
    if (!header || !looksLikeMotiveWave(header)) {
      throw new ImportError('Not a MotiveWave executions CSV (missing expected columns)');
    }
    const col = headerIndex(header);
    const c = {
      account: col('Account'),
      ticket: col('Ticket'),
      orderId: col('Order ID'),
      underlying: col('Underlying'),
      symbol: col('Symbol'),
      time: col('Time'),
      action: col('Action'),
      qty: col('Quantity'),
      price: col('Price'),
      commission: col('Commission'),
      fillId: col('Fill Id'),
    };
    const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');

    const warnings: string[] = [];
    const byAccount = new Map<string, ImportedFill[]>();
    const seenKeys = new Map<string, number>();

    rows.slice(1).forEach((r, i) => {
      const rowNo = i + 2;
      if (r.every((v) => v.trim() === '')) return;
      const symbol = cell(r, c.symbol);
      const underlying = cell(r, c.underlying);
      const side = parseSide(cell(r, c.action));
      const qty = Math.abs(parseNumber(cell(r, c.qty), 'quantity', rowNo));
      const price = parseNumber(cell(r, c.price), 'price', rowNo);
      const time = parseMotiveWaveTime(cell(r, c.time), options.sourceTimezone);
      if (qty === 0) {
        warnings.push(`Row ${rowNo}: zero quantity, skipped`);
        return;
      }

      let externalId = cell(r, c.fillId) || cell(r, c.orderId) || cell(r, c.ticket);
      if (!externalId) {
        const key = `${time}|${side}|${qty}|${price}`;
        const occurrence = (seenKeys.get(key) ?? 0) + 1;
        seenKeys.set(key, occurrence);
        externalId = `${key}|${occurrence}`;
      }

      const commissionText = cell(r, c.commission);
      const commissionReported = commissionText !== '';
      const fill: ImportedFill = {
        source: 'motivewave-csv',
        externalId,
        symbol,
        root: parseRoot(underlying || symbol, options.knownRoots),
        side,
        qty,
        price,
        time,
        commission: commissionReported
          ? Math.abs(parseNumber(commissionText, 'commission', rowNo))
          : 0,
        commissionReported,
        fees: 0,
        seq: i,
      };
      const orderId = cell(r, c.orderId);
      if (orderId && orderId !== externalId) fill.orderId = orderId;

      const account = cell(r, c.account) || 'unknown';
      const list = byAccount.get(account);
      if (list) list.push(fill);
      else byAccount.set(account, [fill]);
    });

    if (byAccount.size === 0) warnings.push('The file contains no executions');
    if ([...byAccount.values()].flat().some((f) => !f.commissionReported)) {
      warnings.push(
        'Commissions are not in this file; the account commission schedule will be applied',
      );
    }

    const accounts: ParsedAccount[] = [...byAccount].map(([externalAccountId, fills]) => ({
      externalAccountId,
      fills,
      ledger: [],
      hints: { platform: 'motivewave', currency: 'USD', pairing: 'fifo-flat' },
    }));
    return { source: 'motivewave-csv', accounts, warnings };
  },
};
