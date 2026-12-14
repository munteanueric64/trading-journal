import { cleanAnnotation, type AnnotationInput } from '../../src/app/annotation';
import { newId } from '../../src/app/ids';
import type { ScreenshotMeta } from '../../src/app/records';
import type { TradeAnnotation } from '../../src/domain/types';
import type { ScreenshotRow, Store } from '../schema';

/**
 * Saves the annotation of a trade (replacing the previous one) and registers new tag and setup
 * names so they are offered as suggestions later.
 */
export function saveAnnotation(
  store: Store,
  tradeId: string,
  input: AnnotationInput,
): TradeAnnotation {
  const row = cleanAnnotation(tradeId, input, Date.now());
  store.tx(() => {
    store.annotations.put(row);
    const knownTags = new Set(store.tags.all().map((t) => t.name.toLowerCase()));
    for (const name of row.tags.filter((t) => !knownTags.has(t.toLowerCase()))) {
      store.tags.insert({ id: newId(), name, category: 'custom' });
    }
    if (row.setup) {
      const setup = row.setup.toLowerCase();
      if (!store.setups.all().some((s) => s.name.toLowerCase() === setup)) {
        store.setups.insert({ id: newId(), name: row.setup });
      }
    }
  });
  return row;
}

export type ScreenshotTarget = { tradeId: string } | { day: string };

export function toMeta(row: ScreenshotRow): ScreenshotMeta {
  const { data: _data, ...meta } = row;
  return meta;
}

export function addScreenshot(
  store: Store,
  target: ScreenshotTarget,
  image: { mime: string; data: Uint8Array },
  createdAt = Date.now(),
): ScreenshotMeta {
  const row: ScreenshotRow = { ...target, ...image, id: newId(), createdAt };
  store.screenshots.insert(row);
  return toMeta(row);
}

export function updateScreenshotCaption(store: Store, id: string, caption: string): void {
  const row = store.screenshots.get(id);
  if (!row) return;
  const { caption: _old, ...rest } = row;
  const trimmed = caption.trim();
  store.screenshots.put(trimmed ? { ...rest, caption: trimmed } : rest);
}

export function deleteScreenshot(store: Store, id: string): void {
  store.screenshots.delete(id);
}
