import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guessMapping } from '../importers/genericCsv';
import { deleteCsvPreset, loadCsvPresets, saveCsvPreset } from './csvPresets';
import { JournalDB } from './schema';

let db: JournalDB;
beforeEach(async () => {
  db = new JournalDB('csv-presets');
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
});

describe('CSV presets', () => {
  it('saves, replaces by name and deletes', async () => {
    const m = guessMapping(['Time', 'Symbol', 'Qty', 'Price'], 'UTC');
    const a = await saveCsvPreset(db, 'Broker X', m);
    await saveCsvPreset(db, 'Other', m);
    const a2 = await saveCsvPreset(db, 'broker x', { ...m, decimal: ',' });
    expect(a2.id).toBe(a.id);
    let presets = await loadCsvPresets(db);
    expect(presets.map((p) => [p.name, p.mapping.decimal])).toEqual([
      ['Other', '.'],
      ['broker x', ','],
    ]);
    await deleteCsvPreset(db, a.id);
    presets = await loadCsvPresets(db);
    expect(presets.map((p) => p.name)).toEqual(['Other']);
  });
});
