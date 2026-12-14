import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ManualTradeInput } from '../../src/domain/manualTrade';
import { addScreenshot } from './annotations';
import { deleteManualTrade, loadManualTrade, saveManualTrade } from './manualTrades';
import { createAccount, importFills, type NewAccount } from './repository';
import { Store } from '../schema';

const account: NewAccount = {
  name: 'Eval',
  platform: 'motivewave',
  kind: 'prop-evaluation',
  status: 'active',
  currency: 'USD',
  startingBalance: 25000,
  pairing: 'fifo-flat',
  externalIds: [],
  commissions: { MES: 0.5 },
  tradingDay: 'cme',
};

const T0 = Date.parse('2026-12-14T15:30:00Z');
const input: ManualTradeInput = {
  symbol: 'MESZ6',
  direction: 'long',
  qty: 2,
  entryTime: T0,
  entryPrice: 6000,
  exitTime: T0 + 600_000,
  exitPrice: 6004.25,
};

let db: Store;
let counter = 0;
let accountId: string;

beforeEach(async () => {
  counter += 1;
  db = Store.open(':memory:');
  accountId = (await createAccount(db, account)).id;
});

afterEach(async () => {
  db.close();
});

describe('saveManualTrade', () => {
  it('stores the trade with its journal and screenshots', async () => {
    const { tradeId, key } = await saveManualTrade(db, {
      accountId,
      input,
      annotation: { setup: 'ORB', tags: ['A+'], notes: 'Clean break' },
    });
    addScreenshot(db, { tradeId: tradeId! }, { mime: 'image/png', data: new Uint8Array([1]) });
    const trade = await db.trades.get(tradeId!);
    // 4.25 × 2 × $5 = 42.50 gross; schedule 0.5/side × 2 contracts × 2 sides = 2.
    expect(trade).toMatchObject({ grossPnl: 42.5, commissions: 2, netPnl: 40.5, status: 'closed' });
    expect(tradeId).toBe(`${accountId}|manual|manual:${key}:open`);
    expect(await db.annotations.get(tradeId!)).toMatchObject({ setup: 'ORB', tags: ['A+'] });
    expect(await db.screenshots.where('tradeId', tradeId!).length).toBe(1);
    expect(await db.setups.count()).toBe(1);
    const batches = await db.importBatches.all();
    expect(batches.map((b) => [b.source, b.fileName])).toEqual([
      ['manual', 'Manual: MESZ6 long 2'],
    ]);
  });

  it('uses the platform profit for instruments without a point value', async () => {
    const { tradeId } = await saveManualTrade(db, {
      accountId,
      input: { ...input, symbol: 'XAUUSD', profit: 55, commission: 3 },
    });
    expect(await db.trades.get(tradeId!)).toMatchObject({
      brokerPnl: true,
      grossPnl: 55,
      netPnl: 52,
    });
  });

  it('edits in place: same trade id, journal kept, no duplicate fills', async () => {
    const first = await saveManualTrade(db, { accountId, input, annotation: { tags: ['x'] } });
    const edited = await saveManualTrade(db, {
      accountId,
      key: first.key,
      input: { ...input, exitPrice: 5998 },
    });
    expect(edited.tradeId).toBe(first.tradeId);
    expect(await db.fills.count()).toBe(2);
    expect(await db.importBatches.count()).toBe(1);
    expect((await db.trades.get(first.tradeId!))?.grossPnl).toBe(-20);
    expect(await db.annotations.get(first.tradeId!)).toMatchObject({ tags: ['x'] });

    const loaded = await loadManualTrade(db, first.tradeId!);
    expect(loaded).toEqual({ accountId, key: first.key, input: { ...input, exitPrice: 5998 } });
  });

  it('deletes the trade with its journal and screenshots', async () => {
    const { key, tradeId } = await saveManualTrade(db, {
      accountId,
      input,
      annotation: { tags: ['x'] },
    });
    addScreenshot(db, { tradeId: tradeId! }, { mime: 'image/png', data: new Uint8Array([1]) });
    await deleteManualTrade(db, accountId, key);
    expect(await db.trades.count()).toBe(0);
    expect(await db.fills.count()).toBe(0);
    expect(await db.importBatches.count()).toBe(0);
    expect(await db.annotations.get(tradeId!)).toBeUndefined();
    expect(await db.screenshots.count()).toBe(0);
  });

  it('finds the trade when the manual entry merges into an imported one', async () => {
    // Imported long 1 MES that is still open when the manual entry happens.
    await importFills(db, {
      accountId,
      source: 'motivewave-csv',
      fileName: 'x.csv',
      fills: [
        {
          source: 'motivewave-csv',
          externalId: 'o1',
          symbol: 'MESZ6',
          root: 'MES',
          side: 'buy',
          qty: 1,
          price: 5990,
          time: T0 - 60_000,
          commission: 0,
          commissionReported: false,
          fees: 0,
          seq: 0,
        },
      ],
    });
    const { tradeId } = await saveManualTrade(db, { accountId, input });
    expect(tradeId).toBe(`${accountId}|motivewave-csv|o1`);
    expect(await loadManualTrade(db, tradeId!)).toBeUndefined();
  });
});
