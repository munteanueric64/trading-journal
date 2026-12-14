import type { TradeAnnotation } from '../../domain/types';
import { screenshotTradeIds } from '../api';
import { useLiveQuery } from '../db';

/** Ids of the trades that have at least one screenshot (metadata only, no image data). */
export function useScreenshotTradeIds(): Set<string> {
  return useLiveQuery(screenshotTradeIds) ?? new Set();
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
