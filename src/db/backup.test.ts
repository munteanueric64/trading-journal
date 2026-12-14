import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BACKUP_TABLES,
  BackupError,
  backupFileName,
  base64ToBytes,
  bytesToBase64,
  createBackup,
  isBackupDue,
  LAST_BACKUP_KEY,
  markBackupDone,
  parseBackup,
  restoreBackup,
  summarizeBackup,
} from './backup';
import { addLedgerEntry, createAccount, importFills, type ImportedFill } from './repository';
import { JournalDB } from './schema';

let counter = 0;
const opened: JournalDB[] = [];
async function freshDb(): Promise<JournalDB> {
  counter += 1;
  const db = new JournalDB(`backup-${counter}`);
  await db.open();
  opened.push(db);
  return db;
}
let db: JournalDB;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  for (const d of opened.splice(0)) {
    d.close();
    await d.delete();
  }
});

const IMAGE_BYTES = new Uint8Array(Array.from({ length: 300 }, (_, i) => i % 256));

async function seed(target: JournalDB) {
  const account = await createAccount(target, {
    name: 'Eval 25K',
    platform: 'motivewave',
    kind: 'prop-evaluation',
    status: 'active',
    currency: 'USD',
    startingBalance: 25000,
    pairing: 'fifo-flat',
    externalIds: ['DEMO-001'],
    commissions: { MES: 0.5 },
    tradingDay: 'cme',
  });
  const fills: ImportedFill[] = [
    ['buy', 7000, '2026-12-09T14:00:00Z'],
    ['sell', 7004, '2026-12-09T14:05:00Z'],
    ['sell', 7010, '2026-12-09T15:00:00Z'],
    ['buy', 7012, '2026-12-09T15:10:00Z'],
  ].map(([side, price, time], i) => ({
    source: 'motivewave-csv',
    externalId: `o${i}`,
    symbol: 'MESZ6',
    root: 'MES',
    side: side as 'buy' | 'sell',
    qty: 2,
    price: price as number,
    time: Date.parse(time as string),
    commission: 0,
    commissionReported: false,
    fees: 0,
    seq: i,
  }));
  await importFills(target, {
    accountId: account.id,
    source: 'motivewave-csv',
    fileName: 'a.csv',
    fills,
  });
  await addLedgerEntry(target, {
    accountId: account.id,
    time: 1,
    kind: 'fee',
    amount: -99,
    affectsBalance: false,
  });
  const tradeId = (await target.trades.orderBy('openTime').first())!.id;
  await target.annotations.put({ tradeId, tags: ['absorption'], notes: 'note', updatedAt: 2 });
  await target.screenshots.add({
    id: 'shot1',
    tradeId,
    blob: new Blob([IMAGE_BYTES], { type: 'image/png' }),
    caption: 'entry',
    createdAt: 3,
  });
  await target.tags.add({ id: 'tag1', name: 'absorption', category: 'orderflow' });
  await target.setups.add({ id: 'set1', name: 'ORB' });
  await target.journal.put({ day: '2026-12-09', preSession: 'plan', updatedAt: 4 });
  await target.settings.put({ key: 'backupReminderDays', value: 3 });
  await markBackupDone(target, 5);
  return account;
}

async function dump(target: JournalDB) {
  const out: Record<string, unknown[]> = {};
  for (const name of [...BACKUP_TABLES, 'trades'] as const) {
    out[name] = await target.table(name).toArray();
  }
  out.screenshots = await Promise.all(
    (out.screenshots as { blob: Blob }[]).map(async (s) => ({
      ...s,
      blob: [s.blob.type, [...new Uint8Array(await s.blob.arrayBuffer())]],
    })),
  );
  return out;
}

describe('base64', () => {
  it('round-trips all byte values', () => {
    const bytes = new Uint8Array(Array.from({ length: 70000 }, (_, i) => (i * 7) % 256));
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    expect(bytesToBase64(new Uint8Array([104, 105]))).toBe('aGk=');
  });
});

describe('backup and restore', () => {
  it('round-trips every table through JSON, rebuilding identical trades', async () => {
    await seed(db);
    const before = await dump(db);
    const backup = await createBackup(db, Date.UTC(2026, 11, 14, 12));
    const text = JSON.stringify(backup);

    expect(backup.tables).not.toHaveProperty('trades');
    expect(backup.tables.settings.map((s) => s.key)).toEqual(['backupReminderDays']);
    expect(summarizeBackup(backup)).toMatchObject({
      accounts: ['Eval 25K'],
      counts: {
        accounts: 1,
        fills: 4,
        ledger: 1,
        annotations: 1,
        screenshots: 1,
        importBatches: 1,
      },
    });

    const target = await freshDb();
    await target.settings.put({ key: 'junk', value: 1 });
    await restoreBackup(target, parseBackup(text));
    const after = await dump(target);

    expect((before.trades as unknown[]).length).toBe(2);
    for (const name of [...BACKUP_TABLES, 'trades']) {
      if (name === 'settings') continue;
      expect(after[name], name).toEqual(before[name]);
    }
    expect(await target.settings.get('junk')).toBeUndefined();
    expect((await target.settings.get(LAST_BACKUP_KEY))?.value).toBe(backup.exportedAt);
    expect((await target.settings.get('backupReminderDays'))?.value).toBe(3);
  });

  it('replaces existing data', async () => {
    const backup = await createBackup(db); // empty journal (instruments only)
    await seed(db);
    await restoreBackup(db, parseBackup(JSON.stringify(backup)));
    expect(await db.accounts.count()).toBe(0);
    expect(await db.trades.count()).toBe(0);
    expect(await db.screenshots.count()).toBe(0);
    expect(await db.instruments.count()).toBeGreaterThan(10);
  });

  it('names the file by export date', () => {
    expect(backupFileName(Date.UTC(2026, 11, 14, 12))).toBe(
      'trading-journal-backup-2026-12-14.json',
    );
  });
});

describe('parseBackup validation', () => {
  async function validText(mutate: (b: Record<string, any>) => void) {
    if ((await db.accounts.count()) === 0) await seed(db);
    const backup = JSON.parse(JSON.stringify(await createBackup(db)));
    mutate(backup);
    return JSON.stringify(backup);
  }
  const fails = (text: string, message: RegExp) => {
    expect(() => parseBackup(text)).toThrow(BackupError);
    expect(() => parseBackup(text)).toThrow(message);
  };

  it('rejects files that are not backups', () => {
    fails('not json', /not valid JSON/);
    fails('{"format":"other"}', /not a trading journal backup/);
    fails('[]', /not a trading journal backup/);
  });
  it('rejects newer or missing versions', async () => {
    fails(await validText((b) => (b.version = 2)), /newer version/);
    fails(await validText((b) => delete b.version), /no valid version/);
  });
  it('rejects rows with missing fields or duplicate keys', async () => {
    fails(await validText((b) => delete b.tables.fills[1].price), /fills row 2: "price"/);
    fails(
      await validText((b) => (b.tables.accounts[0].startingBalance = '25000')),
      /accounts row 1/,
    );
    fails(
      await validText((b) => b.tables.tags.push({ ...b.tables.tags[0] })),
      /tags row 2: duplicate id/,
    );
    fails(await validText((b) => (b.tables.ledger = {})), /"ledger" is not a list/);
  });
  it('rejects broken references and image data', async () => {
    fails(await validText((b) => (b.tables.fills[0].accountId = 'x')), /belongs to an account/);
    fails(await validText((b) => (b.tables.fills[0].batchId = 'x')), /belongs to an import/);
    fails(await validText((b) => (b.tables.screenshots[0].blob = 'x')), /image data is missing/);
    fails(await validText((b) => (b.tables.screenshots[0].blob.base64 = '%%')), /not valid base64/);
  });
  it('treats missing tables as empty', async () => {
    const text = await validText((b) => {
      delete b.tables.journal;
      delete b.tables.setups;
    });
    expect(parseBackup(text).tables.journal).toEqual([]);
  });
});

describe('isBackupDue', () => {
  const day = 86_400_000;
  it('is due without a backup or after the interval, only when there is data', () => {
    expect(isBackupDue(undefined, 7, 10 * day, true)).toBe(true);
    expect(isBackupDue(3 * day, 7, 10 * day, true)).toBe(true);
    expect(isBackupDue(4 * day, 7, 10 * day, true)).toBe(false);
    expect(isBackupDue(undefined, 7, 10 * day, false)).toBe(false);
    expect(isBackupDue(undefined, 0, 10 * day, true)).toBe(false);
  });
});
