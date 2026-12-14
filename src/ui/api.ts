import { signal } from '@preact/signals';
import type { ScreenshotMeta, SettingRow, StoredTrade } from '../app/records';
import type {
  Account,
  ImportBatch,
  InstrumentSpec,
  JournalEntry,
  LedgerEntry,
  Setup,
  Tag,
  TradeAnnotation,
} from '../domain/types';
import { CSV_PRESETS_KEY, type CsvPreset } from '../importers/genericCsv';
import type { CommandName, Commands } from '../../server/api';

/** Row type of each table the server exposes. */
export interface Rows {
  accounts: Account;
  importBatches: ImportBatch;
  trades: StoredTrade;
  annotations: TradeAnnotation;
  journal: JournalEntry;
  ledger: LedgerEntry;
  tags: Tag;
  setups: Setup;
  instruments: InstrumentSpec;
  settings: SettingRow;
  screenshots: ScreenshotMeta;
}
export type TableName = keyof Rows;

/** Bumped after every change; live queries re-run when it changes. */
export const dataVersion = signal(0);
const cache = new Map<string, Promise<unknown>>();

/** Drops cached reads and makes every live query reload. */
export function invalidate(): void {
  cache.clear();
  dataVersion.value += 1;
}

// Data may also change outside the app (another tab, a database tool): reload on return.
if (typeof window !== 'undefined') window.addEventListener('focus', invalidate);

export class ApiFailure extends Error {
  override name = 'ApiFailure';
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      message = ((await res.json()) as { error?: string }).error ?? message;
    } catch {
      // not JSON
    }
    throw new ApiFailure(message);
  }
  return (await res.json()) as T;
}

function cached<T>(path: string): Promise<T> {
  let p = cache.get(path) as Promise<T> | undefined;
  if (!p) {
    p = request<T>(path);
    cache.set(path, p);
    p.catch(() => cache.delete(path));
  }
  return p;
}

/** All rows of a table, or those whose `field` equals `value`. */
export function list<K extends TableName>(
  table: K,
  filter?: { field: keyof Rows[K] & string; value: string },
): Promise<Rows[K][]> {
  const query = filter
    ? `?${encodeURIComponent(filter.field)}=${encodeURIComponent(filter.value)}`
    : '';
  return cached(`/api/tables/${table}${query}`);
}

/** One row by primary key. */
export async function get<K extends TableName>(
  table: K,
  key: string,
): Promise<Rows[K] | undefined> {
  return (
    (await cached<Rows[K] | null>(`/api/tables/${table}/${encodeURIComponent(key)}`)) ?? undefined
  );
}

/** Rows for several keys, in the same order (undefined where missing). */
export async function getMany<K extends TableName>(
  table: K,
  keyField: keyof Rows[K] & string,
  keys: readonly string[],
): Promise<(Rows[K] | undefined)[]> {
  const rows = await list(table);
  const byKey = new Map(rows.map((r) => [String(r[keyField]), r]));
  return keys.map((k) => byKey.get(k));
}

/** Annotations of the given trades, keyed by trade id (trades without one are left out). */
export async function annotationMap(
  tradeIds: readonly string[],
): Promise<Map<string, TradeAnnotation>> {
  const wanted = new Set(tradeIds);
  return new Map(
    (await list('annotations')).flatMap((a) => (wanted.has(a.tradeId) ? [[a.tradeId, a]] : [])),
  );
}

/** Sorts rows by name, as lists of accounts, tags and setups are shown. */
export const byName = <T extends { name: string }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => a.name.localeCompare(b.name));

type Tail<T extends unknown[]> = T extends [unknown, ...infer R] ? R : never;

/** Runs a server command (see `server/api.ts`) and reloads the data. */
export async function call<N extends CommandName>(
  name: N,
  ...args: Tail<Parameters<Commands[N]>>
): Promise<ReturnType<Commands[N]>> {
  try {
    return await request<ReturnType<Commands[N]>>(`/api/rpc/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ args }),
    });
  } finally {
    invalidate();
  }
}

/** Attaches an image to a trade or a trading day. */
export async function uploadScreenshot(
  target: { tradeId: string } | { day: string },
  image: Blob,
): Promise<ScreenshotMeta> {
  const query =
    'tradeId' in target
      ? `tradeId=${encodeURIComponent(target.tradeId)}`
      : `day=${encodeURIComponent(target.day)}`;
  try {
    return await request<ScreenshotMeta>(`/api/screenshots?${query}`, {
      method: 'POST',
      headers: { 'Content-Type': image.type || 'image/png' },
      body: image,
    });
  } finally {
    invalidate();
  }
}

/** Value of a setting, or undefined when it is not set. */
export async function setting<T>(key: string): Promise<T | undefined> {
  return (await get('settings', key))?.value as T | undefined;
}

/** Saved CSV column mappings (a read: unlike the server command, it does not reload data). */
export async function csvPresets(): Promise<CsvPreset[]> {
  const value = await setting<unknown>(CSV_PRESETS_KEY);
  return Array.isArray(value) ? (value as CsvPreset[]) : [];
}

export const screenshotUrl = (id: string) => `/api/screenshots/${encodeURIComponent(id)}/image`;

/** Ids of trades that have at least one screenshot. */
export async function screenshotTradeIds(): Promise<Set<string>> {
  return new Set((await list('screenshots')).flatMap((s) => (s.tradeId ? [s.tradeId] : [])));
}
