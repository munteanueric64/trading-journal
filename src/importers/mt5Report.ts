import type { ImportedFill, ImportedLedgerEntry } from '../db/repository';
import { roundMoney } from '../domain/money';
import type { Side } from '../domain/types';
import { decodeText } from './shared/csv';
import { readHtmlTableGrid } from './shared/htmlTable';
import { assertTimeZone, zonedTimeToUtc } from './shared/time';
import { readXlsxGrid, type CellValue, type Grid } from './shared/xlsx';
import {
  ImportError,
  type ImportFile,
  type ImportOptions,
  type Importer,
  type ParsedAccount,
  type ParsedImport,
} from './types';

const SECTION_TITLES = new Set([
  'Positions',
  'Orders',
  'Deals',
  'Open Positions',
  'Working Orders',
  'Results',
  'Summary',
]);
const TIME_RE = /^(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/;

/** Parses MT5 server time `YYYY.MM.DD HH:mm:ss` in the given timezone. */
export function parseMt5Time(value: CellValue | undefined, timeZone: string): number {
  const m = TIME_RE.exec(String(value ?? '').trim());
  if (!m) throw new ImportError(`Unrecognized MT5 time "${String(value)}"`);
  const [, y, mo, d, h, mi, s = '0'] = m;
  return zonedTimeToUtc(
    { year: +y!, month: +mo!, day: +d!, hour: +h!, minute: +mi!, second: +s },
    timeZone,
  );
}

const isTime = (v: CellValue | undefined) => typeof v === 'string' && TIME_RE.test(v.trim());
const str = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

function num(v: CellValue | undefined, what: string): number {
  if (typeof v === 'number') return v;
  const s = str(v).replace(/\s/g, '');
  if (s === '') return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) throw new ImportError(`Invalid ${what} "${String(v)}"`);
  return n;
}

/** Volume cells look like `1.5` or `0.5 / 0.5` (orders: requested / filled). */
function volume(v: CellValue | undefined): number {
  const first = str(v).split('/')[0]!.trim();
  return num(first, 'volume');
}

function side(v: CellValue | undefined): Side {
  const s = str(v).toLowerCase();
  if (s === 'buy') return 'buy';
  if (s === 'sell') return 'sell';
  throw new ImportError(`Unexpected position type "${String(v)}"`);
}

function firstCell(row: Grid[number] | undefined): string {
  if (!row) return '';
  const i = row.findIndex((v) => v !== undefined && v !== null);
  return i === -1 ? '' : str(row[i]);
}

function isSectionTitle(row: Grid[number] | undefined): boolean {
  if (!row) return false;
  const cells = row.filter((v) => v !== undefined && v !== null);
  return cells.length === 1 && SECTION_TITLES.has(str(cells[0]));
}

/** Column lookup for a header row; duplicate names get `#2`, `#3`… (`Time`, `Time#2`). */
function columns(header: Grid[number]): Map<string, number> {
  const map = new Map<string, number>();
  header.forEach((v, i) => {
    const name = str(v);
    if (!name) return;
    let key = name;
    for (let n = 2; map.has(key); n++) key = `${name}#${n}`;
    map.set(key, i);
  });
  return map;
}

interface Section {
  header: Map<string, number>;
  rows: Grid;
}

/** Finds a section by title; data rows run until the first row that does not start with a time. */
function section(grid: Grid, title: string): Section | undefined {
  const start = grid.findIndex((row) => isSectionTitle(row) && firstCell(row) === title);
  if (start === -1) return undefined;
  const header = columns(grid[start + 1] ?? []);
  const rows: Grid = [];
  for (let i = start + 2; i < grid.length; i++) {
    const row = grid[i] ?? [];
    if (isSectionTitle(row) || !isTime(row[0])) break;
    rows.push(row);
  }
  return { header, rows };
}

/** Label/value pairs such as `Total Net Profit:` → next non-empty cell to the right. */
function labelValues(grid: Grid, fromRow: number, toRow: number): Map<string, CellValue> {
  const out = new Map<string, CellValue>();
  for (let r = fromRow; r < Math.min(toRow, grid.length); r++) {
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const v = row[c];
      if (typeof v !== 'string' || !v.trim().endsWith(':')) continue;
      for (let k = c + 1; k < row.length; k++) {
        const next = row[k];
        if (next !== undefined && next !== null) {
          if (!(typeof next === 'string' && next.trim().endsWith(':')))
            out.set(v.trim().slice(0, -1), next);
          break;
        }
      }
    }
  }
  return out;
}

export interface Mt5AccountInfo {
  login: string;
  currency?: string;
  server?: string;
  mode?: 'hedge' | 'netting';
  company?: string;
}

/** `25779289 (USD, Broker-Server, demo, Hedge)` */
export function parseAccountLine(value: string): Mt5AccountInfo {
  const m = /^\s*(\d+)\s*(?:\((.*)\))?/.exec(value);
  if (!m) throw new ImportError(`Unrecognized account line "${value}"`);
  const info: Mt5AccountInfo = { login: m[1]! };
  const parts = (m[2] ?? '').split(',').map((p) => p.trim());
  if (parts[0] && /^[A-Z]{3}$/.test(parts[0])) info.currency = parts[0];
  if (parts[1]) info.server = parts[1];
  if (parts.some((p) => /^hedg/i.test(p))) info.mode = 'hedge';
  else if (parts.some((p) => /^netting/i.test(p))) info.mode = 'netting';
  return info;
}

/** Parses an MT5 "Trade History Report" grid (read from the XLSX or the HTML export). */
export function parseMt5ReportGrid(
  grid: Grid,
  options: Pick<ImportOptions, 'sourceTimezone'>,
): ParsedImport {
  const titleRow = grid.findIndex((row) => row.length > 0);
  if (titleRow === -1 || firstCell(grid[titleRow]) !== 'Trade History Report') {
    throw new ImportError(
      'Not an MT5 Trade History Report (expected "Trade History Report" in the first row)',
    );
  }
  const tz = options.sourceTimezone;
  if (!tz)
    throw new ImportError(
      'Set the MT5 server timezone of the account before importing (report times have no offset)',
    );
  assertTimeZone(tz);

  const positionsStart = grid.findIndex(
    (row) => isSectionTitle(row) && firstCell(row) === 'Positions',
  );
  const head = labelValues(grid, 0, positionsStart === -1 ? 10 : positionsStart);
  const accountLine = str(head.get('Account'));
  if (!accountLine) throw new ImportError('Account line not found in the report header');
  const info = parseAccountLine(accountLine);
  const company = str(head.get('Company'));
  if (company) info.company = company;
  // The "Name:" row holds the account holder's name; it is deliberately not read.

  const warnings: string[] = [];
  const positions = section(grid, 'Positions');
  if (!positions)
    throw new ImportError(
      'Section "Positions" not found (only English reports are supported for now)',
    );

  const col = (s: Section, name: string) => {
    const i = s.header.get(name);
    if (i === undefined) throw new ImportError(`Column "${name}" not found`);
    return i;
  };
  const P = {
    openTime: col(positions, 'Time'),
    position: col(positions, 'Position'),
    symbol: col(positions, 'Symbol'),
    type: col(positions, 'Type'),
    volume: col(positions, 'Volume'),
    openPrice: col(positions, 'Price'),
    sl: col(positions, 'S / L'),
    tp: col(positions, 'T / P'),
    closeTime: col(positions, 'Time#2'),
    closePrice: col(positions, 'Price#2'),
    commission: col(positions, 'Commission'),
    swap: col(positions, 'Swap'),
    profit: col(positions, 'Profit'),
  };

  const fills: ImportedFill[] = [];
  let seq = 0;
  for (const row of positions.rows) {
    const positionId = str(row[P.position]);
    const symbol = str(row[P.symbol]);
    const openSide = side(row[P.type]);
    const qty = volume(row[P.volume]);
    const common = {
      source: 'mt5-report' as const,
      symbol,
      root: symbol,
      qty,
      fees: 0,
      positionId,
      commissionReported: true,
    };

    const open: ImportedFill = {
      ...common,
      externalId: `pos:${positionId}:open`,
      side: openSide,
      price: num(row[P.openPrice], 'price'),
      time: parseMt5Time(row[P.openTime], tz),
      commission: Math.abs(num(row[P.commission], 'commission')),
      brokerProfit: 0,
      seq: seq++,
    };
    if (str(row[P.tp]) !== '') open.takeProfit = num(row[P.tp], 'take profit');
    fills.push(open);

    if (!isTime(row[P.closeTime])) {
      warnings.push(`Position ${positionId} has no close time; imported as open`);
      continue;
    }
    fills.push({
      ...common,
      externalId: `pos:${positionId}:close`,
      side: openSide === 'buy' ? 'sell' : 'buy',
      price: num(row[P.closePrice], 'price'),
      time: parseMt5Time(row[P.closeTime], tz),
      commission: 0,
      swap: num(row[P.swap], 'swap'),
      brokerProfit: num(row[P.profit], 'profit'),
      seq: seq++,
    });
  }

  // Balance operations (deposits, withdrawals/payouts, credits) from the Deals section.
  const ledger: ImportedLedgerEntry[] = [];
  let startingBalance: number | undefined;
  const deals = section(grid, 'Deals');
  if (deals) {
    const D = {
      time: col(deals, 'Time'),
      deal: col(deals, 'Deal'),
      type: col(deals, 'Type'),
      profit: col(deals, 'Profit'),
      comment: deals.header.get('Comment'),
    };
    for (const row of deals.rows) {
      const type = str(row[D.type]).toLowerCase();
      if (type === 'buy' || type === 'sell') continue;
      const amount = num(row[D.profit], 'amount');
      const comment = D.comment === undefined ? '' : str(row[D.comment]);
      const time = parseMt5Time(row[D.time], tz);
      if (
        startingBalance === undefined &&
        ledger.length === 0 &&
        type === 'balance' &&
        amount > 0
      ) {
        startingBalance = amount; // first deposit = starting balance, not a ledger movement
        continue;
      }
      const entry: ImportedLedgerEntry = {
        externalId: `deal:${str(row[D.deal])}`,
        time,
        kind: amount >= 0 ? 'deposit' : 'withdrawal',
        amount,
        affectsBalance: true,
      };
      const note = [type, comment].filter(Boolean).join(' – ');
      if (note) entry.note = note;
      ledger.push(entry);
    }
  } else {
    warnings.push(
      'Section "Deals" not found: starting balance and balance operations are not imported',
    );
  }

  // Figures reported by MT5, used to verify the import.
  const resultsStart = grid.findIndex((row) => isSectionTitle(row) && firstCell(row) === 'Results');
  const results =
    resultsStart === -1
      ? new Map<string, CellValue>()
      : labelValues(grid, resultsStart + 1, grid.length);
  const summary = labelValues(grid, 0, resultsStart === -1 ? grid.length : resultsStart);
  const reported: ParsedAccount['reported'] = {};
  const netProfit = results.get('Total Net Profit');
  if (netProfit !== undefined) reported.netProfit = num(netProfit, 'net profit');
  const totalTrades = results.get('Total Trades');
  if (totalTrades !== undefined) reported.totalTrades = num(totalTrades, 'total trades');
  const pf = results.get('Profit Factor');
  if (pf !== undefined) reported.profitFactor = num(pf, 'profit factor');
  const balance = summary.get('Balance');
  if (balance !== undefined) reported.balance = num(balance, 'balance');

  if (reported.netProfit !== undefined) {
    const closes = fills.filter((f) => f.externalId.endsWith(':close'));
    const computed = roundMoney(
      closes.reduce((a, f) => a + (f.brokerProfit ?? 0) + (f.swap ?? 0), 0) -
        fills.reduce((a, f) => a + f.commission, 0),
    );
    if (Math.abs(computed - reported.netProfit) > 0.01) {
      warnings.push(
        `Net profit of imported positions (${computed}) differs from the report (${reported.netProfit})`,
      );
    }
  }

  const account: ParsedAccount = {
    externalAccountId: info.login,
    fills,
    ledger,
    hints: { platform: 'mt5', pairing: 'position-id' },
    reported,
  };
  if (info.currency) account.hints.currency = info.currency;
  if (info.company) account.hints.firm = info.company;
  if (startingBalance !== undefined) account.hints.startingBalance = startingBalance;
  if (info.mode === 'netting')
    warnings.push('Netting account: positions are imported one trade per position id');

  return { source: 'mt5-report', accounts: [account], warnings };
}

const isHtml = (name: string) => /\.html?$/i.test(name);

function readGrid(file: ImportFile): Grid {
  if (isHtml(file.name)) return readHtmlTableGrid(decodeText(file.bytes));
  try {
    return readXlsxGrid(file.bytes);
  } catch (e) {
    throw new ImportError(e instanceof Error ? e.message : 'Unreadable .xlsx file');
  }
}

export const mt5ReportImporter: Importer = {
  source: 'mt5-report',
  label: 'MT5 trade history report (XLSX or HTML)',

  detect(file: ImportFile): boolean {
    if (!/\.(xlsx|html?)$/i.test(file.name)) return false;
    try {
      return firstCell(readGrid(file).find((row) => row.length > 0)) === 'Trade History Report';
    } catch {
      return false;
    }
  },

  parse(file: ImportFile, options: ImportOptions): ParsedImport {
    return parseMt5ReportGrid(readGrid(file), options);
  },
};
