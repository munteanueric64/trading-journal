import type { JournalEntry } from '../../src/domain/types';
import type { Store } from '../schema';

export type JournalInput = Pick<JournalEntry, 'preSession' | 'postSession'>;

/** Saves the daily journal of a trading day; an entry with no text is removed. */
export function saveJournalEntry(
  store: Store,
  day: string,
  input: JournalInput,
  now = Date.now(),
): JournalEntry | undefined {
  const row: JournalEntry = { day, updatedAt: now };
  if (input.preSession?.trim()) row.preSession = input.preSession;
  if (input.postSession?.trim()) row.postSession = input.postSession;
  if (!row.preSession && !row.postSession) {
    store.journal.delete(day);
    return undefined;
  }
  store.journal.put(row);
  return row;
}
