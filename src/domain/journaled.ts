import type { TradeAnnotation } from './types';

/**
 * True when the trade has been journaled: a setup, notes, tags, a rating or the rules answer.
 * Stop/risk alone do not count (they only feed the R-multiple).
 */
export function isJournaled(annotation: TradeAnnotation | null | undefined): boolean {
  if (!annotation) return false;
  return Boolean(
    annotation.setup ||
    annotation.notes?.trim() ||
    annotation.tags.length ||
    annotation.rating !== undefined ||
    annotation.rulesFollowed !== undefined,
  );
}
