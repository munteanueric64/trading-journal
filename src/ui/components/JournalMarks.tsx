import type { TradeAnnotation } from '../../domain/types';
import { db, useLiveQuery } from '../db';

/** Ids of the trades that have at least one screenshot (index keys only, no image data). */
export function useScreenshotTradeIds(): Set<string> {
  const keys = useLiveQuery(() => db.screenshots.orderBy('tradeId').uniqueKeys());
  return new Set((keys ?? []).map(String));
}

/** Setup and tags of a trade, plus ✎ when it has notes and 📷 when it has screenshots. */
export function JournalMarks(props: {
  note: TradeAnnotation | undefined;
  hasScreenshots: boolean;
}) {
  const { note, hasScreenshots } = props;
  const text = [note?.setup, ...(note?.tags ?? [])].filter(Boolean).join(' · ');
  return (
    <>
      {text}
      {note?.notes?.trim() && (
        <span class="mark" title="Has notes" aria-label="Has notes" role="img">
          ✎
        </span>
      )}
      {hasScreenshots && (
        <span class="mark" title="Has screenshots" aria-label="Has screenshots" role="img">
          📷
        </span>
      )}
    </>
  );
}
