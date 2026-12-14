import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addLedgerEntry,
  createAccount,
  deleteAccount,
  importFills,
  rebuildTrades,
  undoImport,
  updateAccount,
  type ImportedFill,
  type NewAccount,
} from './repository';
import { JournalDB } from './schema';

const futuresAccount: NewAccount = {
  name: 'Eval 25K',
  platform: 'motivewave',
  firm: 'Example Prop',
  kind: 'prop-evaluation',
  status: 'active',
  currency: 'USD',
  startingBalance: 25000,
  pairing: 'fifo-flat',
  externalIds: ['DEMO-001'],
  commissions: { MES: 0.5, MNQ: 0.5, ES: 1.75 },
  tradingDay: 'cme',
};

let n = 0;
function fill(
  side: 'buy' | 'sell',
  qty: number,
  price: number,
  time: string,
  externalId?: string,
): ImportedFill {
  n += 1;
  return {
    source: 'motivewave-csv',
    externalId: externalId ?? `ord-${n}`,
    symbol: 'MESZ6',
    root: 'MES',
    side,
    qty,
    price,
    time: Date.parse(time),
    commission: 0,
    commissionReported: false,
    fees: 0,
    seq: n,
  };
}

let db: JournalDB;
let dbCounter = 0;

beforeEach(async () => {
  dbCounter += 1;
  db = new JournalDB(`test-${dbCounter}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

describe('JournalDB', () => {
  it('seeds default instrument specs on creation', async () => {
    const mes = await db.instruments.get('MES');
    expect(mes?.pointValue).toBe(5);
  });
});

describe('importFills', () => {
  it('stores fills, builds trades with commissions and trading day', async () => {
    const account = await createAccount(db, futuresAccount);
    const { batch, warnings } = await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills: [
        fill('buy', 2, 7000, '2026-12-09T14:00:00Z'),
        fill('sell', 2, 7002, '2026-12-09T14:05:00Z'),
      ],
    });
    expect(warnings).toEqual([]);
    expect(batch).toMatchObject({ totalFills: 2, addedFills: 2, duplicateFills: 0 });

    const trades = await db.trades.where('accountId').equals(account.id).toArray();
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({
      grossPnl: 20,
      commissions: 2,
      netPnl: 18,
      tradingDay: '2026-12-09',
    });
  });

  it('skips fills that were already imported and duplicates within a file', async () => {
    const account = await createAccount(db, futuresAccount);
    const fills = [
      fill('buy', 1, 7000, '2026-12-09T14:00:00Z', 'X1'),
      fill('sell', 1, 7001, '2026-12-09T14:01:00Z', 'X2'),
    ];
    await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills,
    });

    const second = await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'b.csv',
      fills: [...fills, fills[0]!, fill('buy', 1, 7003, '2026-12-10T14:00:00Z', 'X3')],
    });
    expect(second.batch).toMatchObject({ totalFills: 4, addedFills: 1, duplicateFills: 3 });
    expect(await db.fills.count()).toBe(3);
  });

  it('keeps identical external ids of different accounts apart', async () => {
    const a = await createAccount(db, futuresAccount);
    const b = await createAccount(db, { ...futuresAccount, name: 'Other' });
    const fills = [fill('buy', 1, 7000, '2026-12-09T14:00:00Z', 'SAME')];
    await importFills(db, { accountId: a.id, source: 'motivewave-csv', fileName: 'a.csv', fills });
    const res = await importFills(db, {
      accountId: b.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills,
    });
    expect(res.batch.addedFills).toBe(1);
  });

  it('stores ledger entries from imports without duplicating them', async () => {
    const account = await createAccount(db, futuresAccount);
    const ledger = [
      {
        externalId: 'D1',
        time: Date.parse('2026-12-01T00:00:00Z'),
        kind: 'deposit' as const,
        amount: 100,
        affectsBalance: true,
      },
    ];
    await importFills(db, {
      accountId: account.id,
      source: 'mt5-report',
      fileName: 'r.xlsx',
      fills: [],
      ledger,
    });
    await importFills(db, {
      accountId: account.id,
      source: 'mt5-report',
      fileName: 'r.xlsx',
      fills: [],
      ledger,
    });
    expect(await db.ledger.count()).toBe(1);
  });
});

describe('undoImport', () => {
  it('removes the batch fills and ledger rows and rebuilds trades', async () => {
    const account = await createAccount(db, futuresAccount);
    await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills: [
        fill('buy', 1, 7000, '2026-12-09T14:00:00Z'),
        fill('sell', 1, 7001, '2026-12-09T14:01:00Z'),
      ],
    });
    const { batch } = await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'b.csv',
      fills: [
        fill('buy', 1, 7000, '2026-12-10T14:00:00Z'),
        fill('sell', 1, 6999, '2026-12-10T14:01:00Z'),
      ],
      ledger: [{ externalId: 'F', time: 0, kind: 'fee', amount: -10, affectsBalance: true }],
    });
    expect(await db.trades.count()).toBe(2);

    await undoImport(db, batch.id);
    expect(await db.trades.count()).toBe(1);
    expect(await db.fills.count()).toBe(2);
    expect(await db.ledger.count()).toBe(0);
    expect(await db.importBatches.count()).toBe(1);
  });
});

describe('rebuildTrades', () => {
  it('keeps annotations when trades are rebuilt (e.g. after changing commissions)', async () => {
    const account = await createAccount(db, futuresAccount);
    await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills: [
        fill('buy', 1, 7000, '2026-12-09T14:00:00Z'),
        fill('sell', 1, 7001, '2026-12-09T14:01:00Z'),
      ],
    });
    const [trade] = await db.trades.toArray();
    await db.annotations.put({
      tradeId: trade!.id,
      tags: ['absorption'],
      notes: 'good read',
      updatedAt: 1,
    });

    await db.accounts.update(account.id, { commissions: { MES: 1 } });
    await rebuildTrades(db, account.id);

    const [rebuilt] = await db.trades.toArray();
    expect(rebuilt!.id).toBe(trade!.id);
    expect(rebuilt!.commissions).toBe(2);
    expect((await db.annotations.get(trade!.id))?.notes).toBe('good read');
  });

  it('uses instrument specs edited by the user', async () => {
    const account = await createAccount(db, futuresAccount);
    await db.instruments.update('MES', { pointValue: 10 });
    await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills: [
        fill('buy', 1, 7000, '2026-12-09T14:00:00Z'),
        fill('sell', 1, 7001, '2026-12-09T14:01:00Z'),
      ],
    });
    expect((await db.trades.toArray())[0]!.grossPnl).toBe(10);
  });
});

describe('account maintenance', () => {
  it('updateAccount rebuilds trades with the new commissions', async () => {
    const account = await createAccount(db, futuresAccount);
    await importFills(db, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills: [
        fill('buy', 1, 7000, '2026-12-09T14:00:00Z'),
        fill('sell', 1, 7001, '2026-12-09T14:01:00Z'),
      ],
    });
    await updateAccount(db, account.id, { commissions: { MES: 2 } });
    expect((await db.trades.toArray())[0]!.netPnl).toBe(1);
  });

  it('deleteAccount removes only that account and its data', async () => {
    const keep = await createAccount(db, futuresAccount);
    const drop = await createAccount(db, { ...futuresAccount, name: 'Drop' });
    for (const acc of [keep, drop]) {
      await importFills(db, {
        accountId: acc.id,
        source: 'motivewave-csv',
        fileName: 'a.csv',
        fills: [
          fill('buy', 1, 7000, '2026-12-09T14:00:00Z'),
          fill('sell', 1, 7001, '2026-12-09T14:01:00Z'),
        ],
      });
      await addLedgerEntry(db, {
        accountId: acc.id,
        time: 1,
        kind: 'fee',
        amount: -100,
        affectsBalance: false,
      });
    }
    const dropTrade = (await db.trades.where('accountId').equals(drop.id).first())!;
    await db.annotations.put({ tradeId: dropTrade.id, tags: [], updatedAt: 1 });
    const keepTrade = (await db.trades.where('accountId').equals(keep.id).first())!;
    const image = new Blob(['png'], { type: 'image/png' });
    await db.screenshots.bulkAdd([
      { id: 's1', tradeId: dropTrade.id, blob: image, createdAt: 1 },
      { id: 's2', tradeId: keepTrade.id, blob: image, createdAt: 1 },
    ]);

    await deleteAccount(db, drop.id);
    expect((await db.accounts.toArray()).map((a) => a.name)).toEqual(['Eval 25K']);
    expect(await db.trades.count()).toBe(1);
    expect(await db.fills.count()).toBe(2);
    expect(await db.ledger.count()).toBe(1);
    expect(await db.importBatches.count()).toBe(1);
    expect(await db.annotations.count()).toBe(0);
    expect(await db.screenshots.toCollection().primaryKeys()).toEqual(['s2']);
  });
});
