import { liveQuery } from 'dexie';
import { useEffect, useState } from 'preact/hooks';
import { JournalDB } from '../db/schema';

/** The app's single database connection. */
export const db = new JournalDB();

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

/**
 * Subscribes a component to an IndexedDB query; re-renders whenever the queried data changes.
 * Returns `undefined` until the first result for the current `deps` arrives: a result for
 * earlier deps is never returned, so forms keyed on it cannot start from another record's data.
 */
export function useLiveQuery<T>(
  query: () => Promise<T> | T,
  deps: readonly unknown[] = [],
): T | undefined {
  const [state, setState] = useState<{ value: T; deps: readonly unknown[] } | undefined>(undefined);
  useEffect(() => {
    const subscription = liveQuery(query).subscribe({
      next: (value) => setState({ value, deps }),
      error: (error: unknown) => console.error('Live query failed', error),
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state && sameDeps(state.deps, deps) ? state.value : undefined;
}
