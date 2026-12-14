import { liveQuery } from 'dexie';
import { useEffect, useState } from 'preact/hooks';
import { JournalDB } from '../db/schema';

/** The app's single database connection. */
export const db = new JournalDB();

/**
 * Subscribes a component to an IndexedDB query; re-renders whenever the queried data changes.
 * Returns `undefined` until the first result arrives.
 */
export function useLiveQuery<T>(
  query: () => Promise<T> | T,
  deps: readonly unknown[] = [],
): T | undefined {
  const [state, setState] = useState<{ value: T } | undefined>(undefined);
  useEffect(() => {
    const subscription = liveQuery(query).subscribe({
      next: (value) => setState({ value }),
      error: (error: unknown) => console.error('Live query failed', error),
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state?.value;
}
