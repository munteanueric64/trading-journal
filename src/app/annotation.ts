import type { TradeAnnotation } from '../domain/types';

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
