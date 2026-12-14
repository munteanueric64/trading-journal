// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { get, invalidate } from './api';
import { useLiveQuery } from './db';

// A fake journal server: GET /api/tables/journal/:day answers from this map.
const days = new Map<string, { day: string; preSession: string; updatedAt: number }>([
  ['d1', { day: 'd1', preSession: 'first day', updatedAt: 1 }],
  ['d2', { day: 'd2', preSession: 'second day', updatedAt: 1 }],
]);
vi.stubGlobal(
  'fetch',
  vi.fn(async (url: string) => {
    const day = decodeURIComponent(url.split('/').pop()!);
    return new Response(JSON.stringify(days.get(day) ?? null), {
      headers: { 'Content-Type': 'application/json' },
    });
  }),
);
afterAll(() => vi.unstubAllGlobals());

const seen: (string | undefined)[] = [];
function Note({ day }: { day: string }) {
  const entry = useLiveQuery(() => get('journal', day).then((e) => e?.preSession ?? ''), [day]);
  seen.push(entry);
  return <p>{entry ?? 'loading'}</p>;
}

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

describe('useLiveQuery', () => {
  it('never returns the result of earlier deps after the deps change', async () => {
    const root = document.createElement('div');
    await act(() => render(<Note day="d1" />, root));
    await flush();
    expect(root.textContent).toBe('first day');

    seen.length = 0;
    await act(() => render(<Note day="d2" />, root));
    await flush();
    expect(seen).not.toContain('first day');
    expect(root.textContent).toBe('second day');

    // A change on the server shows after the data is invalidated (as every command does).
    days.set('d2', { day: 'd2', preSession: 'edited', updatedAt: 2 });
    await act(() => invalidate());
    await flush();
    expect(root.textContent).toBe('edited');
  });
});
