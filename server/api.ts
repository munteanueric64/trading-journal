import { LAST_BACKUP_KEY, parseBackup } from '../src/app/backupFormat';
import type { AnnotationInput } from '../src/app/annotation';
import type { CsvMapping } from '../src/importers/genericCsv';
import { DEFAULT_INSTRUMENTS } from '../src/domain/instruments';
import type { InstrumentSpec, LedgerEntry } from '../src/domain/types';
import type { Store } from './schema';
import {
  addScreenshot,
  deleteScreenshot,
  saveAnnotation,
  toMeta,
  updateScreenshotCaption,
  type ScreenshotTarget,
} from './store/annotations';
import { createBackup, restoreBackup } from './store/backup';
import { saveJournalEntry, type JournalInput } from './store/journal';
import {
  deleteManualTrade,
  loadManualTrade,
  saveManualTrade,
  type SaveManualTradeRequest,
} from './store/manualTrades';
import {
  addLedgerEntry,
  createAccount,
  deleteAccount,
  deleteLedgerEntry,
  importFills,
  rebuildAllTrades,
  undoImport,
  updateAccount,
  type ImportRequest,
  type NewAccount,
} from './store/repository';
import { deleteCsvPreset, loadCsvPresets, saveCsvPreset, setSetting } from './store/settings';

/** Tables the app may read in full (screenshots are listed without their image data). */
export const READABLE_TABLES = [
  'accounts',
  'importBatches',
  'trades',
  'annotations',
  'journal',
  'ledger',
  'tags',
  'setups',
  'instruments',
  'settings',
  'screenshots',
] as const;
export type ReadableTable = (typeof READABLE_TABLES)[number];

export function isReadable(name: string): name is ReadableTable {
  return (READABLE_TABLES as readonly string[]).includes(name);
}

/** Rows of a table, optionally filtered by one field (`?field=value`). */
export function readTable(store: Store, name: ReadableTable, filter?: [string, string]): unknown[] {
  const table = store[name];
  const fields = table.spec.columns.map((c) => c.field);
  let rows: unknown[];
  if (filter && fields.includes(filter[0])) rows = table.where(filter[0], filter[1]);
  else if (filter) throw new ApiError(400, `Unknown field ${filter[0]}`);
  else rows = table.all();
  return name === 'screenshots' ? (rows as Parameters<typeof toMeta>[0][]).map(toMeta) : rows;
}

export function readRow(store: Store, name: ReadableTable, key: string): unknown {
  const row = store[name].get(key);
  if (row === undefined) return null;
  return name === 'screenshots' ? toMeta(row as Parameters<typeof toMeta>[0]) : row;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Replaces the instrument list and rebuilds every account's trades. */
function replaceInstruments(store: Store, specs: InstrumentSpec[]): void {
  store.tx(() => {
    store.instruments.clear();
    store.instruments.putMany(specs);
    rebuildAllTrades(store);
  });
}

/** Deletes every record and puts back the default instruments. */
function deleteAllData(store: Store): void {
  store.tx(() => {
    for (const name of READABLE_TABLES) store[name].clear();
    store.fills.clear();
    store.instruments.putMany(DEFAULT_INSTRUMENTS.map((s) => ({ ...s })));
  });
}

/**
 * Commands the app can call (`POST /api/rpc/<name>` with `{ "args": [...] }`). Each one runs
 * the same logic the browser version had, on the SQLite store.
 */
export const COMMANDS = {
  createAccount: (s: Store, input: NewAccount) => createAccount(s, input),
  updateAccount: (s: Store, id: string, changes: Partial<NewAccount>) =>
    updateAccount(s, id, changes),
  deleteAccount: (s: Store, id: string) => deleteAccount(s, id),
  importFills: (s: Store, request: ImportRequest) => importFills(s, request),
  undoImport: (s: Store, batchId: string) => undoImport(s, batchId),
  addLedgerEntry: (s: Store, entry: Omit<LedgerEntry, 'id'>) => addLedgerEntry(s, entry),
  deleteLedgerEntry: (s: Store, id: string) => deleteLedgerEntry(s, id),
  saveAnnotation: (s: Store, tradeId: string, input: AnnotationInput) =>
    saveAnnotation(s, tradeId, input),
  updateScreenshotCaption: (s: Store, id: string, caption: string) =>
    updateScreenshotCaption(s, id, caption),
  deleteScreenshot: (s: Store, id: string) => deleteScreenshot(s, id),
  saveJournalEntry: (s: Store, day: string, input: JournalInput) =>
    saveJournalEntry(s, day, input) ?? null,
  setSetting: (s: Store, key: string, value: unknown) => setSetting(s, key, value ?? undefined),
  loadCsvPresets: (s: Store) => loadCsvPresets(s),
  saveCsvPreset: (s: Store, name: string, mapping: CsvMapping) => saveCsvPreset(s, name, mapping),
  deleteCsvPreset: (s: Store, id: string) => deleteCsvPreset(s, id),
  saveManualTrade: (s: Store, request: SaveManualTradeRequest) => saveManualTrade(s, request),
  loadManualTrade: (s: Store, tradeId: string) => loadManualTrade(s, tradeId) ?? null,
  deleteManualTrade: (s: Store, accountId: string, key: string) =>
    deleteManualTrade(s, accountId, key),
  replaceInstruments: (s: Store, specs: InstrumentSpec[]) => replaceInstruments(s, specs),
  /** Validates and restores a backup file's text (the browser version's format works too). */
  restoreBackup: (s: Store, text: string) => {
    restoreBackup(s, parseBackup(text));
    return null;
  },
  markBackupDone: (s: Store, at: number) => setSetting(s, LAST_BACKUP_KEY, at),
  deleteAllData: (s: Store) => deleteAllData(s),
} as const;

export type Commands = typeof COMMANDS;
export type CommandName = keyof Commands;

export function isCommand(name: string): name is CommandName {
  return Object.hasOwn(COMMANDS, name);
}

export function runCommand(store: Store, name: CommandName, args: unknown[]): unknown {
  const fn = COMMANDS[name] as (s: Store, ...a: unknown[]) => unknown;
  return fn(store, ...args) ?? null;
}

export { addScreenshot, createBackup, type ScreenshotTarget };
