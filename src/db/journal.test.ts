import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveJournalEntry } from './journal';
import { JournalDB } from './schema';

let db: JournalDB;
let n = 0;
beforeEach(async () => {
  n += 1;
  db = new JournalDB(`journal-${n}`);
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
});

describe('saveJournalEntry', () => {
  it('stores text as written and removes the entry when emptied', async () => {
    await saveJournalEntry(
      db,
      '2026-12-14',
      { preSession: 'Plan:\n- wait for open', postSession: ' ' },
      1,
    );
    expect(await db.journal.get('2026-12-14')).toEqual({
      day: '2026-12-14',
      preSession: 'Plan:\n- wait for open',
      updatedAt: 1,
    });
    await saveJournalEntry(db, '2026-12-14', { preSession: '', postSession: '' }, 2);
    expect(await db.journal.count()).toBe(0);
  });
});
