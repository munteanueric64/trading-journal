import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanAnnotation, normalizeTags } from '../../src/app/annotation';
import type { ImportedFill } from '../../src/app/records';
import {
  addScreenshot,
  deleteScreenshot,
  saveAnnotation,
  updateScreenshotCaption,
} from './annotations';
import { createAccount, importFills, rebuildTrades } from './repository';
import { Store } from '../schema';

let db: Store;
let counter = 0;
beforeEach(async () => {
  counter += 1;
  db = Store.open(':memory:');
});
afterEach(async () => {
  db.close();
});

describe('normalizeTags', () => {
  it('trims, collapses spaces and removes case-insensitive duplicates', () => {
    expect(normalizeTags([' absorption ', 'FOMO', '', 'Absorption', 'late  entry'])).toEqual([
      'absorption',
      'FOMO',
      'late entry',
    ]);
  });
});

describe('cleanAnnotation', () => {
  it('drops empty text and invalid values', () => {
    expect(
      cleanAnnotation(
        't1',
        { tags: [], setup: '  ', notes: ' ', rating: 7, riskAmount: 0, initialStop: Number.NaN },
        5,
      ),
    ).toEqual({ tradeId: 't1', tags: [], updatedAt: 5 });
  });
  it('keeps valid values; notes keep their original formatting', () => {
    expect(
      cleanAnnotation(
        't1',
        {
          tags: ['a'],
          setup: ' ORB ',
          notes: 'line 1\n  line 2',
          rating: 4,
          rulesFollowed: false,
          initialStop: 4995.25,
          riskAmount: 120,
        },
        5,
      ),
    ).toEqual({
      tradeId: 't1',
      tags: ['a'],
      setup: 'ORB',
      notes: 'line 1\n  line 2',
      rating: 4,
      rulesFollowed: false,
      initialStop: 4995.25,
      riskAmount: 120,
      updatedAt: 5,
    });
  });
});

describe('saveAnnotation', () => {
  it('stores the annotation and registers new tags and setups once', async () => {
    await saveAnnotation(db, 't1', { tags: ['absorption', 'FOMO'], setup: 'ORB' });
    await saveAnnotation(db, 't2', { tags: ['fomo', 'iceberg'], setup: 'orb' });
    expect((await db.tags.all()).map((t) => t.name).sort()).toEqual([
      'FOMO',
      'absorption',
      'iceberg',
    ]);
    expect((await db.setups.all()).map((s) => s.name)).toEqual(['ORB']);
    expect((await db.annotations.get('t2'))?.tags).toEqual(['fomo', 'iceberg']);
  });

  it('replaces the previous annotation', async () => {
    await saveAnnotation(db, 't1', { tags: ['a'], rating: 3, notes: 'x' });
    await saveAnnotation(db, 't1', { tags: [] });
    const row = await db.annotations.get('t1');
    expect(row?.tags).toEqual([]);
    expect(row?.rating).toBeUndefined();
    expect(row?.notes).toBeUndefined();
  });

  it('survives trade rebuilds and re-imports (stable trade ids)', async () => {
    const account = await createAccount(db, {
      name: 'Eval',
      platform: 'motivewave',
      kind: 'prop-evaluation',
      status: 'active',
      currency: 'USD',
      startingBalance: 25000,
      pairing: 'fifo-flat',
      externalIds: [],
      commissions: {},
      tradingDay: 'cme',
    });
    const fills: ImportedFill[] = [
      ['buy', 7000, '2026-12-09T14:00:00Z'],
      ['sell', 7002, '2026-12-09T14:05:00Z'],
    ].map(([side, price, time], i) => ({
      source: 'motivewave-csv',
      externalId: `o${i}`,
      symbol: 'MESZ6',
      root: 'MES',
      side: side as 'buy' | 'sell',
      qty: 1,
      price: price as number,
      time: Date.parse(time as string),
      commission: 0,
      commissionReported: false,
      fees: 0,
      seq: i,
    }));
    const request = {
      accountId: account.id,
      source: 'motivewave-csv' as const,
      fileName: 'a',
      fills,
    };
    await importFills(db, request);
    const tradeId = (await db.trades.all())[0]!.id;
    await saveAnnotation(db, tradeId, { tags: ['a'], notes: 'keep me' });

    await rebuildTrades(db, account.id);
    await importFills(db, request);
    expect((await db.trades.all()).map((t) => t.id)).toEqual([tradeId]);
    expect((await db.annotations.get(tradeId))?.notes).toBe('keep me');
  });
});

describe('screenshots', () => {
  it('adds, captions and deletes', async () => {
    const shot = addScreenshot(
      db,
      { tradeId: 't1' },
      { mime: 'image/png', data: new TextEncoder().encode('png-bytes') },
    );
    expect('data' in shot).toBe(false);
    await updateScreenshotCaption(db, shot.id, '  entry  ');
    let row = await db.screenshots.get(shot.id);
    expect(row?.caption).toBe('entry');
    expect(row?.mime).toBe('image/png');
    expect(new TextDecoder().decode(row?.data)).toBe('png-bytes');
    await updateScreenshotCaption(db, shot.id, '');
    row = await db.screenshots.get(shot.id);
    expect(row && 'caption' in row).toBe(false);
    await deleteScreenshot(db, shot.id);
    expect(await db.screenshots.count()).toBe(0);
  });
});
