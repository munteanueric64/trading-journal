import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createAccount, importFills } from '../db/repository';
import { JournalDB } from '../db/schema';
import { computeBalance } from '../domain/balance';
import { DEFAULT_INSTRUMENTS } from '../domain/instruments';
import { motiveWaveImporter, parseMotiveWaveTime } from './motivewave';
import { ImportError, type ImportFile } from './types';

const knownRoots = DEFAULT_INSTRUMENTS.map((s) => s.root);
const sample: ImportFile = {
  name: 'Executions_sample.csv',
  bytes: new Uint8Array(
    readFileSync(new URL('../../samples/motivewave/Executions_sample.csv', import.meta.url)),
  ),
};
const csv = (text: string, name = 'Executions_x.csv'): ImportFile => ({
  name,
  bytes: new TextEncoder().encode(text),
});
const HEADER =
  'Account,Ticket,"Order ID",Underlying,Symbol,Exchange,Time,Action,Quantity,Price,Commission,"Fill Id"\n';

describe('parseMotiveWaveTime', () => {
  it('parses offsets before and after the EU DST change', () => {
    expect(parseMotiveWaveTime('09/15/2026 18:39:18.876+0300')).toBe(
      Date.parse('2026-09-15T15:39:18.876Z'),
    );
    expect(parseMotiveWaveTime('11/19/2026 16:21:38.693+0200')).toBe(
      Date.parse('2026-11-19T14:21:38.693Z'),
    );
  });

  it('accepts colon offsets, Z and missing milliseconds', () => {
    expect(parseMotiveWaveTime('11/19/2026 16:21:38-05:00')).toBe(
      Date.parse('2026-11-19T21:21:38Z'),
    );
    expect(parseMotiveWaveTime('11/19/2026 16:21:38Z')).toBe(Date.parse('2026-11-19T16:21:38Z'));
  });

  it('uses the fallback timezone when there is no offset, and fails without one', () => {
    expect(parseMotiveWaveTime('11/19/2026 16:21:38', 'Europe/Bucharest')).toBe(
      Date.parse('2026-11-19T14:21:38Z'),
    );
    expect(() => parseMotiveWaveTime('11/19/2026 16:21:38')).toThrow(ImportError);
  });

  it('rejects other formats', () => {
    expect(() => parseMotiveWaveTime('2026-11-19 16:21:38')).toThrow(ImportError);
    expect(() => parseMotiveWaveTime('13/19/2026 16:21:38+0200')).toThrow(ImportError);
  });
});

describe('motiveWaveImporter.detect', () => {
  it('recognizes the sample and rejects other CSVs', () => {
    expect(motiveWaveImporter.detect(sample)).toBe(true);
    expect(motiveWaveImporter.detect(csv('Date,Open,High,Low,Close\n'))).toBe(false);
    expect(motiveWaveImporter.detect({ ...sample, name: 'report.xlsx' })).toBe(false);
  });
});

describe('motiveWaveImporter.parse', () => {
  const parsed = motiveWaveImporter.parse(sample, { knownRoots });
  const account = parsed.accounts[0]!;

  it('reads all executions of the account', () => {
    expect(parsed.accounts).toHaveLength(1);
    expect(account.externalAccountId).toBe('DEMO-ACCOUNT-001');
    expect(account.fills).toHaveLength(22);
    expect(account.hints).toMatchObject({ platform: 'motivewave', pairing: 'fifo-flat' });
  });

  it('maps fields of the first row', () => {
    expect(account.fills[0]).toMatchObject({
      externalId: '500107',
      symbol: 'ESZ6',
      root: 'ES',
      side: 'buy',
      qty: 1,
      price: 6000,
      time: Date.parse('2026-10-20T13:30:05.120Z'),
      commission: 0,
      commissionReported: false,
    });
  });

  it('warns that commissions are missing', () => {
    expect(parsed.warnings.join(' ')).toMatch(/commission/i);
  });

  it('uses the reported commission when present', () => {
    const p = motiveWaveImporter.parse(
      csv(`${HEADER}A1,1,1,MES,MESZ6,CME,"11/19/2026 16:21:38.693+0200",BOT,2,6000,-1.24,F1\n`),
      { knownRoots },
    );
    expect(p.accounts[0]!.fills[0]).toMatchObject({
      externalId: 'F1',
      commission: 1.24,
      commissionReported: true,
    });
  });

  it('builds stable fallback ids when no id columns are filled', () => {
    const row = 'A1,,,MES,MESZ6,CME,"11/19/2026 16:21:38.693+0200",BOT,1,6000,,\n';
    const p = motiveWaveImporter.parse(csv(HEADER + row + row), { knownRoots });
    const ids = p.accounts[0]!.fills.map((f) => f.externalId);
    expect(new Set(ids).size).toBe(2);
    expect(
      motiveWaveImporter
        .parse(csv(HEADER + row + row), { knownRoots })
        .accounts[0]!.fills.map((f) => f.externalId),
    ).toEqual(ids);
  });

  it('splits rows by account', () => {
    const p = motiveWaveImporter.parse(
      csv(
        `${HEADER}A1,1,1,MES,MESZ6,CME,"11/19/2026 16:21:38+0200",BOT,1,6000,,\nA2,2,2,MES,MESZ6,CME,"11/19/2026 16:21:39+0200",SLD,1,6000,,\n`,
      ),
      { knownRoots },
    );
    expect(p.accounts.map((a) => a.externalAccountId)).toEqual(['A1', 'A2']);
  });

  it('reports the row number of invalid values', () => {
    expect(() =>
      motiveWaveImporter.parse(
        csv(`${HEADER}A1,1,1,MES,MESZ6,CME,"11/19/2026 16:21:38+0200",BOT,x,6000,,\n`),
        {
          knownRoots,
        },
      ),
    ).toThrow(/Row 2/);
  });

  it('rejects files with missing columns', () => {
    expect(() => motiveWaveImporter.parse(csv('Account,Symbol\nA,B\n'), { knownRoots })).toThrow(
      ImportError,
    );
  });
});

describe('MotiveWave sample end-to-end', () => {
  it('imports into an account and reconciles the expected balance', async () => {
    const db = new JournalDB('mw-e2e');
    const acc = await createAccount(db, {
      name: 'Demo 25K',
      platform: 'motivewave',
      kind: 'prop-evaluation',
      status: 'active',
      currency: 'USD',
      startingBalance: 25000,
      pairing: 'fifo-flat',
      externalIds: ['DEMO-ACCOUNT-001'],
      commissions: { ES: 1.75, MES: 0.5, MNQ: 0.5 },
      tradingDay: 'cme',
    });
    const parsed = motiveWaveImporter.parse(sample, { knownRoots });
    const { warnings } = await importFills(db, {
      accountId: acc.id,
      source: parsed.source,
      fileName: sample.name,
      fills: parsed.accounts[0]!.fills,
    });
    expect(warnings).toEqual([]);

    const trades = await db.trades.orderBy('openTime').toArray();
    expect(trades).toHaveLength(9);
    expect(trades.every((t) => t.status === 'closed')).toBe(true);
    expect(trades.filter((t) => t.id.endsWith(':r'))).toHaveLength(1);
    expect(trades.map((t) => t.tradingDay)).toEqual([
      ...Array(3).fill('2026-10-20'),
      ...Array(6).fill('2026-11-03'),
    ]);

    // Expected values computed independently from the sample (cash flow × point value).
    const summary = computeBalance(acc, trades, []);
    expect(summary.commissions).toBe(18.5);
    expect(summary.tradingPnl).toBe(149.02);
    expect(summary.balance).toBe(25149.02);

    db.close();
    await db.delete();
  });
});
