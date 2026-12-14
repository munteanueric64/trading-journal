import { newId } from '../../src/app/ids';
import { CSV_PRESETS_KEY, type CsvMapping, type CsvPreset } from '../../src/importers/genericCsv';
import type { Store } from '../schema';

export function getSetting(store: Store, key: string): unknown {
  return store.settings.get(key)?.value;
}

export function setSetting(store: Store, key: string, value: unknown): void {
  if (value === undefined) store.settings.delete(key);
  else store.settings.put({ key, value });
}

export function loadCsvPresets(store: Store): CsvPreset[] {
  const value = getSetting(store, CSV_PRESETS_KEY);
  return Array.isArray(value) ? (value as CsvPreset[]) : [];
}

/** Saves a mapping under a name; a preset with the same name (any case) is replaced. */
export function saveCsvPreset(store: Store, name: string, mapping: CsvMapping): CsvPreset {
  return store.tx(() => {
    const presets = loadCsvPresets(store);
    const existing = presets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const preset: CsvPreset = { id: existing?.id ?? newId(), name, mapping };
    setSetting(store, CSV_PRESETS_KEY, [...presets.filter((p) => p !== existing), preset]);
    return preset;
  });
}

export function deleteCsvPreset(store: Store, id: string): void {
  store.tx(() => {
    setSetting(
      store,
      CSV_PRESETS_KEY,
      loadCsvPresets(store).filter((p) => p.id !== id),
    );
  });
}
