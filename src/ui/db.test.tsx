// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterAll, describe, expect, it } from 'vitest';
import { db, useLiveQuery } from './db';

const seen: (string | undefined)[] = [];
function Note({ day }: { day: string }) {
  const entry = useLiveQuery(() => db.journal.get(day).then((e) => e?.preSession ?? ''), [day]);
  seen.push(entry);
  return <p>{entry ?? 'loading'}</p>;
}

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

afterAll(async () => {
  db.close();
  await db.delete();
});

describe('useLiveQuery', () => {
  it('never returns the result of earlier deps after the deps change', async () => {
    await db.journal.bulkPut([
      { day: 'd1', preSession: 'first day', updatedAt: 1 },
      { day: 'd2', preSession: 'second day', updatedAt: 1 },
    ]);
    const root = document.createElement('div');
    await act(() => render(<Note day="d1" />, root));
    await flush();
    expect(root.textContent).toBe('first day');

    seen.length = 0;
    await act(() => render(<Note day="d2" />, root));
    await flush();
    expect(seen).not.toContain('first day');
    expect(root.textContent).toBe('second day');

    // Live updates still arrive.
    await act(async () => {
      await db.journal.update('d2', { preSession: 'edited' });
    });
    await flush();
    expect(root.textContent).toBe('edited');
  });
});
