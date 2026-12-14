import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createAccount, importFills } from '../db/repository';
import { JournalDB } from '../db/schema';
import { computeBalance } from '../domain/balance';
import { mt5ReportImporter, parseAccountLine, parseMt5ReportGrid, parseMt5Time } from './mt5Report';
import { ImportError, type ImportFile } from './types';

const sample: ImportFile = {
  name: 'ReportHistory-sample.xlsx',
  bytes: new Uint8Array(
    readFileSync(new URL('../../samples/mt5/ReportHistory-sample.xlsx', import.meta.url)),
  ),
};
const htmlSample: ImportFile = {
  name: 'ReportHistory-sample.html',
  bytes: new Uint8Array(
    readFileSync(new URL('../../samples/mt5/ReportHistory-sample.html', import.meta.url)),
  ),
};
const options = { knownRoots: [], sourceTimezone: 'Europe/Athens' };

describe('parseMt5Time', () => {
  it('converts server time with DST', () => {
    expect(parseMt5Time('2026.09.28 17:06:32', 'Europe/Athens')).toBe(
      Date.parse('2026-09-28T14:06:32Z'),
    );
    expect(parseMt5Time('2026.12.08 12:35:04', 'Europe/Athens')).toBe(
      Date.parse('2026-12-08T10:35:04Z'),
    );
    expect(parseMt5Time('2026.12.08 12:35', 'UTC')).toBe(Date.parse('2026-12-08T12:35:00Z'));
  });

  it('rejects other formats', () => {
    expect(() => parseMt5Time('08/12/2026 12:35', 'UTC')).toThrow(ImportError);
  });
});

describe('parseAccountLine', () => {
  it('extracts login, currency, server and mode', () => {
    expect(parseAccountLine('10000001 (USD, ExampleBroker-Server, demo, Hedge)')).toEqual({
      login: '10000001',
      currency: 'USD',
      server: 'ExampleBroker-Server',
      mode: 'hedge',
    });
    expect(parseAccountLine('42 (EUR, X-Live, real, Netting)').mode).toBe('netting');
    expect(parseAccountLine('42').login).toBe('42');
  });
});

describe('mt5ReportImporter', () => {
  it('detects the report', () => {
    expect(mt5ReportImporter.detect(sample)).toBe(true);
    expect(mt5ReportImporter.detect({ ...sample, name: 'x.csv' })).toBe(false);
    expect(mt5ReportImporter.detect({ name: 'x.xlsx', bytes: new Uint8Array([1, 2, 3]) })).toBe(
      false,
    );
  });

  const parsed = mt5ReportImporter.parse(sample, options);
  const account = parsed.accounts[0]!;

  it('reads the account header without the holder name', () => {
    expect(account.externalAccountId).toBe('10000001');
    expect(account.hints).toEqual({
      platform: 'mt5',
      pairing: 'position-id',
      currency: 'USD',
      firm: 'Example Broker Ltd',
      startingBalance: 5000,
    });
    expect(JSON.stringify(parsed)).not.toContain('Demo Trader');
  });

  it('turns each position into an open and a close fill', () => {
    expect(account.fills).toHaveLength(14);
    const [open, close] = account.fills;
    expect(open).toMatchObject({
      externalId: 'pos:1001:open',
      positionId: '1001',
      symbol: 'EURUSD',
      root: 'EURUSD',
      side: 'sell',
      qty: 0.5,
      price: 1.1,
      time: Date.parse('2026-09-28T14:06:32Z'),
      commission: 2,
      commissionReported: true,
    });
    expect(close).toMatchObject({
      externalId: 'pos:1001:close',
      side: 'buy',
      price: 1.099,
      brokerProfit: 50,
      swap: 0,
      commission: 0,
    });
  });

  it('keeps the take profit but not the (possibly moved) stop loss', () => {
    const open = account.fills.find((f) => f.externalId === 'pos:1006:open')!;
    expect(open.takeProfit).toBe(1.098);
    expect(open.stopLoss).toBeUndefined();
  });

  it('imports balance operations after the initial deposit as ledger entries', () => {
    expect(account.ledger).toEqual([
      {
        externalId: 'deal:3016',
        time: Date.parse('2026-12-10T07:00:00Z'),
        kind: 'withdrawal',
        amount: -50,
        affectsBalance: true,
        note: 'balance – Payout',
      },
    ]);
  });

  it('reads the figures reported by MT5 and finds no mismatch', () => {
    expect(account.reported).toEqual({
      netProfit: 103.29,
      totalTrades: 7,
      profitFactor: 3.42351, // 145.91 / 42.62
      balance: 5053.29,
    });
    expect(parsed.warnings).toEqual([]);
  });

  it('requires the server timezone', () => {
    expect(() => mt5ReportImporter.parse(sample, { knownRoots: [] })).toThrow(/timezone/);
  });

  it('rejects grids that are not a trade history report', () => {
    expect(() => parseMt5ReportGrid([['Something else']], options)).toThrow(ImportError);
    expect(() =>
      parseMt5ReportGrid([['Trade History Report'], ['Account:', , , '1 (USD)']], options),
    ).toThrow(/Positions/);
  });

  it('warns when positions do not add up to the reported net profit', () => {
    const grid = [
      ['Trade History Report'],
      ['Account:', , , '1 (USD, S, demo, Hedge)'],
      ['Positions'],
      [
        'Time',
        'Position',
        'Symbol',
        'Type',
        'Volume',
        'Price',
        'S / L',
        'T / P',
        'Time',
        'Price',
        'Commission',
        'Swap',
        'Profit',
      ],
      [
        '2026.12.01 10:00:00',
        1,
        'EURUSD',
        'buy',
        '0.1',
        1.1,
        ,
        ,
        '2026.12.01 11:00:00',
        1.101,
        -0.4,
        0,
        10,
      ],
      ['Results'],
      ['Total Net Profit:', , , 20],
    ];
    const p = parseMt5ReportGrid(grid, options);
    expect(p.warnings.join(' ')).toMatch(/differs/);
    expect(p.warnings.join(' ')).toMatch(/Deals/);
  });
});

describe('mt5ReportImporter – HTML export', () => {
  it('detects the UTF-16 HTML report', () => {
    expect(mt5ReportImporter.detect(htmlSample)).toBe(true);
    expect(
      mt5ReportImporter.detect({
        name: 'x.html',
        bytes: new TextEncoder().encode('<html><tr><td>Hi</td></tr>'),
      }),
    ).toBe(false);
  });

  it('produces exactly the same data as the XLSX export', () => {
    const fromHtml = mt5ReportImporter.parse(htmlSample, options);
    const fromXlsx = mt5ReportImporter.parse(sample, options);
    expect(fromHtml).toEqual(fromXlsx);
    expect(JSON.stringify(fromHtml)).not.toContain('Demo Trader');
  });
});

describe('MT5 sample end-to-end', () => {
  it('imports trades and ledger and reproduces the reported balance', async () => {
    const parsed = mt5ReportImporter.parse(sample, options);
    const a = parsed.accounts[0]!;
    const db = new JournalDB('mt5-e2e');
    const acc = await createAccount(db, {
      name: 'Demo 5K',
      platform: 'mt5',
      kind: 'prop-evaluation',
      status: 'active',
      currency: 'USD',
      startingBalance: a.hints.startingBalance!,
      pairing: 'position-id',
      externalIds: [a.externalAccountId],
      commissions: {},
      sourceTimezone: 'Europe/Athens',
      tradingDay: 'calendar',
    });
    const { warnings } = await importFills(db, {
      accountId: acc.id,
      source: parsed.source,
      fileName: sample.name,
      fills: a.fills,
      ledger: a.ledger,
    });
    expect(warnings).toEqual([]);

    const trades = await db.trades.toArray();
    expect(trades).toHaveLength(a.reported!.totalTrades!);
    expect(trades.every((t) => t.brokerPnl && t.status === 'closed')).toBe(true);

    const summary = computeBalance(acc, trades, await db.ledger.toArray());
    expect(summary.tradingPnl).toBe(a.reported!.netProfit);
    expect(summary.balance).toBe(a.reported!.balance);

    // Re-importing the same report adds nothing.
    const again = await importFills(db, {
      accountId: acc.id,
      source: parsed.source,
      fileName: sample.name,
      fills: a.fills,
      ledger: a.ledger,
    });
    expect(again.batch.addedFills).toBe(0);
    expect(await db.ledger.count()).toBe(1);

    db.close();
    await db.delete();
  });
});
