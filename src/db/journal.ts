import type { JournalEntry } from '../domain/types';
import type { JournalDB } from './schema';

export type JournalInput = Pick<JournalEntry, 'preSession' | 'postSession'>;

/** Saves the daily journal of a trading day; an entry with no text is removed. */
export async function saveJournalEntry(
  db: JournalDB,
  day: string,
  input: JournalInput,
  now = Date.now(),
): Promise<JournalEntry | undefined> {
  const row: JournalEntry = { day, updatedAt: now };
  if (input.preSession?.trim()) row.preSession = input.preSession;
  if (input.postSession?.trim()) row.postSession = input.postSession;
  if (!row.preSession && !row.postSession) {
    await db.journal.delete(day);
    return undefined;
  }
  await db.journal.put(row);
  return row;
}
