import { useEffect, useState } from 'preact/hooks';
import { dataVersion } from './api';

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

/**
 * Runs a query against the journal server and re-runs it whenever data changes.
 * Returns `undefined` until the first result for the current `deps` arrives: a result for
 * earlier deps is never returned, so forms keyed on it cannot start from another record's data.
 */
export function useLiveQuery<T>(
  query: () => Promise<T> | T,
  deps: readonly unknown[] = [],
): T | undefined {
  const version = dataVersion.value;
  const [state, setState] = useState<{ value: T; deps: readonly unknown[] } | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(query)
      .then(
        (value) => {
          if (!cancelled) setState({ value, deps });
        },
        (error: unknown) => console.error('Query failed', error),
      );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);
  return state && sameDeps(state.deps, deps) ? state.value : undefined;
}
