import { CSV_PRESETS_KEY, type CsvMapping, type CsvPreset } from '../importers/genericCsv';
import { newId } from './repository';
import type { JournalDB } from './schema';

export async function loadCsvPresets(db: JournalDB): Promise<CsvPreset[]> {
  const row = await db.settings.get(CSV_PRESETS_KEY);
  return Array.isArray(row?.value) ? (row.value as CsvPreset[]) : [];
}

/** Saves a mapping under a name; a preset with the same name (any case) is replaced. */
export async function saveCsvPreset(
  db: JournalDB,
  name: string,
  mapping: CsvMapping,
): Promise<CsvPreset> {
  return db.transaction('rw', db.settings, async () => {
    const presets = await loadCsvPresets(db);
    const existing = presets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const preset: CsvPreset = { id: existing?.id ?? newId(), name, mapping };
    const next = [...presets.filter((p) => p !== existing), preset];
    await db.settings.put({ key: CSV_PRESETS_KEY, value: next });
    return preset;
  });
}

export async function deleteCsvPreset(db: JournalDB, id: string): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const presets = await loadCsvPresets(db);
    await db.settings.put({ key: CSV_PRESETS_KEY, value: presets.filter((p) => p.id !== id) });
  });
}
