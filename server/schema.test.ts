import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCHEMA_VERSION, Store } from './schema';
import { createAccount, importFills } from './store/repository';
import { saveAnnotation } from './store/annotations';

let store: Store;
beforeEach(() => {
  store = Store.open(':memory:');
});
afterEach(() => store.close());

describe('Store', () => {
  it('creates the schema, seeds instruments and sets the version', () => {
    const { user_version } = store.db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    expect(user_version).toBe(SCHEMA_VERSION);
    expect(store.instruments.get('MES')?.pointValue).toBe(5);
  });

  it('stores booleans, JSON and NULLs and reads them back without undefined fields', () => {
    const account = createAccount(store, {
      name: 'A',
      platform: 'mt5',
      kind: 'prop-evaluation',
      status: 'active',
      currency: 'USD',
      startingBalance: 5000,
      pairing: 'position-id',
      externalIds: ['1'],
      commissions: { XAUUSD: 3 },
      tradingDay: 'calendar',
      archived: false,
    });
    const row = store.accounts.get(account.id)!;
    expect(row).toEqual(account);
    expect('firm' in row).toBe(false);
    const raw = store.db.prepare('SELECT archived, commissions FROM accounts').get();
    expect(raw).toEqual({ archived: 0, commissions: '{"XAUUSD":3}' });
  });

  it('rolls back a transaction on error, including nested ones', () => {
    expect(() =>
      store.tx(() => {
        store.settings.put({ key: 'a', value: 1 });
        store.tx(() => store.settings.put({ key: 'b', value: 2 }));
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(store.settings.count()).toBe(0);
    store.tx(() => store.settings.put({ key: 'c', value: [1] }));
    expect(store.settings.get('c')?.value).toEqual([1]);
  });

  it('refuses a database from a newer version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tj-'));
    try {
      const path = join(dir, 'j.db');
      const first = Store.open(path);
      first.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
      first.close();
      expect(() => Store.open(path)).toThrow(/newer version/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exposes analysis views joining trades, accounts and the journal', () => {
    const account = createAccount(store, {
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
    });
    const base = {
      source: 'motivewave-csv' as const,
      symbol: 'MESZ6',
      root: 'MES',
      qty: 2,
      commission: 0,
      commissionReported: false,
      fees: 0,
    };
    importFills(store, {
      accountId: account.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills: [
        {
          ...base,
          externalId: '1',
          side: 'buy',
          price: 6000,
          time: Date.parse('2026-12-09T15:00:00Z'),
          seq: 0,
        },
        {
          ...base,
          externalId: '2',
          side: 'sell',
          price: 6004,
          time: Date.parse('2026-12-09T15:02:00Z'),
          seq: 1,
        },
      ],
    });
    const tradeId = store.trades.all()[0]!.id;
    saveAnnotation(store, tradeId, { tags: ['A+'], setup: 'ORB' });
    expect(
      store.db
        .prepare('SELECT account, setup, size, net_pnl, costs, duration_s FROM v_trades')
        .all(),
    ).toEqual([{ account: 'Eval', setup: 'ORB', size: 2, net_pnl: 38, costs: 2, duration_s: 120 }]);
    expect(store.db.prepare('SELECT trading_day, trades, wins, net_pnl FROM v_days').all()).toEqual(
      [{ trading_day: '2026-12-09', trades: 1, wins: 1, net_pnl: 38 }],
    );
  });
});
