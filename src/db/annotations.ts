import type { Screenshot, TradeAnnotation } from '../domain/types';
import { newId } from './repository';
import type { JournalDB } from './schema';

export type AnnotationInput = Omit<TradeAnnotation, 'tradeId' | 'updatedAt'>;

/** Trims, drops empties and de-duplicates tag names (case-insensitive, first spelling wins). */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/\s+/g, ' ');
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/** Builds a clean annotation row: empty text and invalid numbers are dropped. */
export function cleanAnnotation(
  tradeId: string,
  input: AnnotationInput,
  now: number,
): TradeAnnotation {
  const row: TradeAnnotation = { tradeId, tags: normalizeTags(input.tags), updatedAt: now };
  const setup = input.setup?.trim();
  if (setup) row.setup = setup;
  if (input.notes?.trim()) row.notes = input.notes;
  if (
    input.rating !== undefined &&
    Number.isInteger(input.rating) &&
    input.rating >= 1 &&
    input.rating <= 5
  ) {
    row.rating = input.rating;
  }
  if (input.rulesFollowed !== undefined) row.rulesFollowed = input.rulesFollowed;
  if (input.initialStop !== undefined && Number.isFinite(input.initialStop)) {
    row.initialStop = input.initialStop;
  }
  if (input.riskAmount !== undefined && input.riskAmount > 0) row.riskAmount = input.riskAmount;
  return row;
}

/**
 * Saves the annotation of a trade (replacing the previous one) and registers new tag and setup
 * names so they are offered as suggestions later.
 */
export async function saveAnnotation(
  db: JournalDB,
  tradeId: string,
  input: AnnotationInput,
): Promise<TradeAnnotation> {
  const row = cleanAnnotation(tradeId, input, Date.now());
  await db.transaction('rw', [db.annotations, db.tags, db.setups], async () => {
    await db.annotations.put(row);
    const knownTags = new Set((await db.tags.toArray()).map((t) => t.name.toLowerCase()));
    const newTags = row.tags.filter((t) => !knownTags.has(t.toLowerCase()));
    if (newTags.length) {
      await db.tags.bulkAdd(newTags.map((name) => ({ id: newId(), name, category: 'custom' })));
    }
    if (row.setup) {
      const setup = row.setup;
      const exists = await db.setups
        .filter((s) => s.name.toLowerCase() === setup.toLowerCase())
        .count();
      if (!exists) await db.setups.add({ id: newId(), name: setup });
    }
  });
  return row;
}

export async function addScreenshot(
  db: JournalDB,
  input: Omit<Screenshot, 'id' | 'createdAt'>,
): Promise<Screenshot> {
  const row: Screenshot = { ...input, id: newId(), createdAt: Date.now() };
  await db.screenshots.add(row);
  return row;
}

export async function updateScreenshotCaption(
  db: JournalDB,
  id: string,
  caption: string,
): Promise<void> {
  const trimmed = caption.trim();
  await db.screenshots
    .where('id')
    .equals(id)
    .modify((s) => {
      if (trimmed) s.caption = trimmed;
      else delete s.caption;
    });
}

export async function deleteScreenshot(db: JournalDB, id: string): Promise<void> {
  await db.screenshots.delete(id);
}
