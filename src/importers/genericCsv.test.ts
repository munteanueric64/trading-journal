import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAccount, importFills } from '../db/repository';
import { JournalDB } from '../db/schema';
import { computeBalance } from '../domain/balance';
import { DEFAULT_INSTRUMENTS } from '../domain/instruments';
import {
  findPreset,
  genericCsvImporter,
  guessDateOrder,
  guessDecimal,
  guessMapping,
  missingColumns,
  parseGenericCsv,
  parseGenericTime,
  parseLocaleNumber,
  readRows,
  type CsvMapping,
} from './genericCsv';
import { ImportError } from './types';

const knownRoots = DEFAULT_INSTRUMENTS.map((s) => s.root);
const SAMPLE = readFileSync(
  new URL('../../samples/generic/trades_sample.csv', import.meta.url),
  'utf8',
);

function sampleMapping(): CsvMapping {
  const header = readRows(SAMPLE, { delimiter: 'auto', skipRows: 0 })[0]!;
  return { ...guessMapping(header, 'Europe/Bucharest'), dateOrder: 'dmy', decimal: ',' };
}

describe('parseGenericTime', () => {
  it('reads the three date orders and the separators', () => {
    const utc = Date.UTC(2026, 10, 3, 14, 31, 5);
    expect(parseGenericTime('2026-11-03 14:31:05', 'ymd', 'UTC')).toBe(utc);
    expect(parseGenericTime('11/03/2026 14:31:05', 'mdy', 'UTC')).toBe(utc);
    expect(parseGenericTime('03.11.2026 14:31:05', 'dmy', 'UTC')).toBe(utc);
    expect(parseGenericTime('2026-11-03T14:31:05', 'ymd', 'UTC')).toBe(utc);
    expect(parseGenericTime('03/11/26', 'dmy', 'UTC')).toBe(Date.UTC(2026, 10, 3));
  });
  it('uses the timezone, an explicit offset, AM/PM, fractions and a separate time', () => {
    // 16:31:05 in Bucharest on 3 Nov 2026 (EET, UTC+2) is 14:31:05 UTC.
    expect(parseGenericTime('03.11.2026 16:31:05', 'dmy', 'Europe/Bucharest')).toBe(
      Date.UTC(2026, 10, 3, 14, 31, 5),
    );
    expect(parseGenericTime('2026-11-03 16:31:05+0300', 'ymd', 'UTC')).toBe(
      Date.UTC(2026, 10, 3, 13, 31, 5),
    );
    expect(parseGenericTime('2026-11-03 16:31:05Z', 'ymd', 'Europe/Bucharest')).toBe(
      Date.UTC(2026, 10, 3, 16, 31, 5),
    );
    expect(parseGenericTime('11/3/2026 12:05:00 AM', 'mdy', 'UTC')).toBe(
      Date.UTC(2026, 10, 3, 0, 5),
    );
    expect(parseGenericTime('11/3/2026 1:05 PM', 'mdy', 'UTC')).toBe(Date.UTC(2026, 10, 3, 13, 5));
    expect(parseGenericTime('2026-11-03 14:31:05.25', 'ymd', 'UTC')).toBe(
      Date.UTC(2026, 10, 3, 14, 31, 5, 250),
    );
    expect(parseGenericTime('03.11.2026', 'dmy', 'UTC', '16:31')).toBe(
      Date.UTC(2026, 10, 3, 16, 31),
    );
  });
  it('reads epoch timestamps', () => {
    expect(parseGenericTime('1793716265', 'epoch-s', 'UTC')).toBe(1793716265000);
    expect(parseGenericTime('1793716265123', 'epoch-ms', 'UTC')).toBe(1793716265123);
  });
  it('rejects impossible dates instead of rolling them over', () => {
    expect(() => parseGenericTime('11/03/2026', 'dmy', 'UTC')).not.toThrow();
    expect(() => parseGenericTime('03/13/2026', 'dmy', 'UTC')).toThrow(ImportError);
    expect(() => parseGenericTime('2026-02-30', 'ymd', 'UTC')).toThrow(/Invalid date/);
    expect(() => parseGenericTime('2026-11-03 25:00', 'ymd', 'UTC')).toThrow(ImportError);
    expect(() => parseGenericTime('yesterday', 'ymd', 'UTC')).toThrow(/Unrecognized date/);
  });
});

describe('number and format guesses', () => {
  it('parses numbers with either decimal separator', () => {
    expect(parseLocaleNumber('6.050,25', ',')).toBe(6050.25);
    expect(parseLocaleNumber('6,050.25', '.')).toBe(6050.25);
    expect(parseLocaleNumber('$ 1 234.5', '.')).toBe(1234.5);
    expect(parseLocaleNumber('(12.50)', '.')).toBe(-12.5);
    expect(parseLocaleNumber('-0,5', ',')).toBe(-0.5);
    expect(parseLocaleNumber('abc', '.')).toBeNaN();
    expect(parseLocaleNumber('', '.')).toBeNaN();
  });
  it('guesses the decimal separator and the date order', () => {
    expect(guessDecimal(['6.050,25', '21.100,50', '0,50'])).toBe(',');
    expect(guessDecimal(['6050.25', '1,234.50'])).toBe('.');
    expect(guessDateOrder(['03.11.2026'])).toBe('dmy');
    expect(guessDateOrder(['11/03/2026', '11/14/2026'])).toBe('mdy');
    expect(guessDateOrder(['14/11/2026'])).toBe('dmy');
    expect(guessDateOrder(['2026-11-03 10:00'])).toBe('ymd');
    expect(guessDateOrder(['1793716265'])).toBe('epoch-s');
  });
  it('guesses columns from common header names', () => {
    expect(
      guessMapping(
        ['Date', 'Time', 'Instrument', 'B/S', 'Qty', 'Fill Price', 'Comm', 'Exec ID'],
        'UTC',
      ).columns,
    ).toEqual({
      time: 'Date',
      timeOfDay: 'Time',
      symbol: 'Instrument',
      side: 'B/S',
      qty: 'Qty',
      price: 'Fill Price',
      commission: 'Comm',
      id: 'Exec ID',
    });
    expect(
      guessMapping(
        ['Account', 'Timestamp', 'Symbol', 'Quantity', 'Price', 'Commission', 'Exchange Fees'],
        'UTC',
      ).columns,
    ).toEqual({
      time: 'Timestamp',
      symbol: 'Symbol',
      qty: 'Quantity',
      price: 'Price',
      commission: 'Commission',
      fees: 'Exchange Fees',
      account: 'Account',
    });
  });
});

describe('parseGenericCsv', () => {
  it('parses the synthetic sample', () => {
    const parsed = parseGenericCsv(SAMPLE, sampleMapping(), { knownRoots });
    expect(parsed.source).toBe('generic-csv');
    expect(parsed.accounts).toHaveLength(1);
    const [acc] = parsed.accounts;
    expect(acc!.externalAccountId).toBe('CSV');
    expect(acc!.fills).toHaveLength(10); // 11 rows, one with zero quantity
    expect(acc!.fills[0]).toMatchObject({
      externalId: 'E-1001',
      symbol: 'MESZ6',
      root: 'MES',
      side: 'buy',
      qty: 2,
      price: 6050.25,
      time: Date.UTC(2026, 10, 3, 14, 31, 5),
      commission: 1,
      commissionReported: true,
    });
    expect(acc!.fills.find((f) => f.externalId === 'E-1006')?.commissionReported).toBe(false);
    expect(parsed.warnings).toContain('Row 8: zero quantity, skipped');
  });

  it('uses the quantity sign when there is no side column, and an account column', () => {
    const text =
      'Acct,When,Sym,Qty,Px\nA1,2026-11-03 10:00,ESZ6,3,6000\nA2,2026-11-03 10:05,ESZ6,-3,6001\n';
    const mapping: CsvMapping = {
      ...guessMapping(['Acct', 'When', 'Sym', 'Qty', 'Px'], 'UTC'),
      columns: { time: 'When', symbol: 'Sym', qty: 'Qty', price: 'Px', account: 'Acct' },
    };
    const parsed = parseGenericCsv(text, mapping, { knownRoots });
    expect(
      parsed.accounts.map((a) => [a.externalAccountId, a.fills[0]!.side, a.fills[0]!.qty]),
    ).toEqual([
      ['A1', 'buy', 3],
      ['A2', 'sell', 3],
    ]);
    expect(parsed.warnings.some((w) => w.startsWith('No execution id column'))).toBe(true);
  });

  it('skips lines before the header and reports clear errors', () => {
    const text =
      'Report for account X\n\nSymbol,Time,Side,Qty,Price\nESZ6,2026-11-03 10:00,Buy,1,6000\n';
    const mapping: CsvMapping = {
      ...guessMapping(['Symbol', 'Time', 'Side', 'Qty', 'Price'], 'UTC'),
      skipRows: 2,
    };
    expect(parseGenericCsv(text, mapping, { knownRoots }).accounts[0]!.fills).toHaveLength(1);
    expect(() => parseGenericCsv(text, { ...mapping, skipRows: 0 }, { knownRoots })).toThrow(
      /Columns not found/,
    );
    const bad = text.replace('Buy', 'Long-ish');
    expect(() => parseGenericCsv(bad, mapping, { knownRoots })).toThrow(
      /Row 4: side "Long-ish" is neither/,
    );
    expect(() => parseGenericCsv(text.replace('6000', 'n/a'), mapping, { knownRoots })).toThrow(
      /Row 4: invalid price "n\/a"/,
    );
  });

  it('finds a saved preset by its columns', () => {
    const mapping = sampleMapping();
    const presets = [
      {
        id: '1',
        name: 'Other',
        mapping: { ...mapping, columns: { ...mapping.columns, id: 'Nope' } },
      },
      { id: '2', name: 'Broker X', mapping },
    ];
    expect(findPreset(presets, SAMPLE)?.name).toBe('Broker X');
    expect(findPreset(presets, 'a,b,c\n1,2,3')).toBeUndefined();
    expect(missingColumns(mapping, ['Date'])).toContain('Instrument');
  });
});

describe('generic CSV end to end (sample → DB → trades → balance)', () => {
  let db: JournalDB;
  beforeEach(async () => {
    db = new JournalDB('generic-e2e');
    await db.open();
  });
  afterEach(async () => {
    db.close();
    await db.delete();
  });

  it('matches the values computed by hand from the sample', async () => {
    const importer = genericCsvImporter(sampleMapping());
    const bytes = new TextEncoder().encode(SAMPLE);
    const parsed = importer.parse({ name: 'trades_sample.csv', bytes }, { knownRoots });
    const account = await createAccount(db, {
      name: 'Generic',
      platform: 'other',
      kind: 'prop-evaluation',
      status: 'active',
      currency: 'USD',
      startingBalance: 25000,
      pairing: 'fifo-flat',
      externalIds: ['CSV'],
      commissions: { MES: 0.5, MNQ: 0.5 },
      tradingDay: 'cme',
    });
    const request = {
      accountId: account.id,
      source: 'generic-csv' as const,
      fileName: 'trades_sample.csv',
      fills: parsed.accounts[0]!.fills,
    };
    await importFills(db, request);
    const trades = (await db.trades.where('accountId').equals(account.id).sortBy('openTime')).map(
      (t) => [t.root, t.direction, t.grossPnl, t.commissions, t.netPnl],
    );
    // By hand (MES $5/pt, MNQ $2/pt):
    // 1 MES long 2 @6050.25 → 6052.75: +2.5 × 2 × 5 = 25.00, comm 1+1 → 23.00
    // 2 MNQ short 1 @21100.50 → 21110: −9.5 × 2 = −19.00, comm 0.5+0.5 → −20.00
    // 3 MES long 1 @6049 + 1 @6048 → 2 @6051.50: (2.5 + 3.5) × 5 = 30.00,
    //   comm 0.5 + 0.5 (empty → schedule MES 0.50) + 1.00 → 28.00
    // 4 MNQ long 1 @21200 → reversal sell 2 @21205.25: +5.25 × 2 = 10.50, comm 0.5 + 0.5 → 9.50
    // 5 MNQ short 1 @21205.25 → 21201.25: +4 × 2 = 8.00, comm 0.5 + 0.5 → 7.00
    expect(trades).toEqual([
      ['MES', 'long', 25, 2, 23],
      ['MNQ', 'short', -19, 1, -20],
      ['MES', 'long', 30, 2, 28],
      ['MNQ', 'long', 10.5, 1, 9.5],
      ['MNQ', 'short', 8, 1, 7],
    ]);
    const all = await db.trades.toArray();
    const balance = computeBalance(account, all, []);
    expect(balance.balance).toBe(25047.5);

    const again = await importFills(db, request);
    expect(again.batch.addedFills).toBe(0);
    expect(again.batch.duplicateFills).toBe(10);
  });
});
