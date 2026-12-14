import type { NewAccount } from '../../src/app/records';
import { makeFillId, newId } from '../../src/app/ids';
import type {
  ImportedFill,
  ImportedLedgerEntry,
  StoredFill,
  StoredTrade,
} from '../../src/app/records';
import { applyCommissionSchedule } from '../../src/domain/commissions';
import { buildSpecIndex } from '../../src/domain/instruments';
import { pairFills, type PairingWarning } from '../../src/domain/pairing';
import { CME_TRADING_DAY, tradingDay } from '../../src/domain/tradingDay';
import type { Account, ImportBatch, ImportSource, LedgerEntry } from '../../src/domain/types';
import type { Store } from '../schema';

export type { NewAccount };

export function createAccount(store: Store, input: NewAccount): Account {
  const account: Account = { ...input, id: newId(), createdAt: Date.now() };
  store.accounts.insert(account);
  return account;
}

export interface ImportRequest {
  accountId: string;
  source: ImportSource;
  fileName: string;
  fills: readonly ImportedFill[];
  ledger?: readonly ImportedLedgerEntry[];
}

export interface ImportResult {
  batch: ImportBatch;
  warnings: PairingWarning[];
}

/**
 * Stores new fills (skipping ones already imported, also duplicates within the file),
 * records the import batch and rebuilds the account's trades.
 */
export function importFills(store: Store, request: ImportRequest): ImportResult {
  const { accountId, source } = request;
  if (!store.accounts.get(accountId)) throw new Error(`Unknown account ${accountId}`);
  const batchId = newId();

  const unique = new Map<string, StoredFill>();
  for (const f of request.fills) {
    const id = makeFillId(accountId, source, f.externalId);
    if (!unique.has(id)) unique.set(id, { ...f, id, accountId, batchId });
  }
  const ledgerRows: LedgerEntry[] = (request.ledger ?? []).map(({ externalId, ...e }) => ({
    ...e,
    id: makeFillId(accountId, source, `ledger:${externalId}`),
    accountId,
    batchId,
  }));

  return store.tx(() => {
    const ids = [...unique.keys()];
    const existing = store.fills.getMany(ids);
    const fresh = ids.filter((_, i) => existing[i] === undefined).map((id) => unique.get(id)!);
    store.fills.insertMany(fresh);

    const existingLedger = store.ledger.getMany(ledgerRows.map((e) => e.id));
    store.ledger.insertMany(ledgerRows.filter((_, i) => existingLedger[i] === undefined));

    const batch: ImportBatch = {
      id: batchId,
      accountId,
      source,
      fileName: request.fileName,
      importedAt: Date.now(),
      totalFills: request.fills.length,
      addedFills: fresh.length,
      duplicateFills: request.fills.length - fresh.length,
    };
    store.importBatches.insert(batch);
    const warnings = rebuildTrades(store, accountId);
    return { batch, warnings };
  });
}

/** Removes everything an import added and rebuilds the account's trades. */
export function undoImport(store: Store, batchId: string): void {
  const batch = store.importBatches.get(batchId);
  if (!batch) return;
  store.tx(() => {
    store.fills.deleteWhere('batchId', batchId);
    store.ledger.deleteWhere('batchId', batchId);
    store.importBatches.delete(batchId);
    rebuildTrades(store, batch.accountId);
  });
}

/** Recomputes all trades of an account from its fills. Annotations are untouched. */
export function rebuildTrades(store: Store, accountId: string): PairingWarning[] {
  const account = store.accounts.get(accountId);
  if (!account) throw new Error(`Unknown account ${accountId}`);

  const fills = store.fills.where('accountId', accountId);
  const priced = applyCommissionSchedule(fills, account.commissions);
  const { trades, warnings } = pairFills(priced, {
    strategy: account.pairing,
    specs: buildSpecIndex(store.instruments.all()),
  });
  const dayOptions =
    account.tradingDay === 'cme'
      ? CME_TRADING_DAY
      : { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, rolloverHour: 0 };
  const stored: StoredTrade[] = trades.map((t) => ({
    ...t,
    tradingDay: tradingDay(t.openTime, dayOptions),
  }));
  store.tx(() => {
    store.trades.deleteWhere('accountId', accountId);
    store.trades.putMany(stored);
  });
  return warnings;
}

/** Updates an account and rebuilds its trades (commissions, pairing or trading day may change). */
export function updateAccount(
  store: Store,
  id: string,
  changes: Partial<NewAccount>,
): PairingWarning[] {
  const current = store.accounts.get(id);
  if (!current) throw new Error(`Unknown account ${id}`);
  return store.tx(() => {
    store.accounts.put({ ...current, ...changes, id, createdAt: current.createdAt });
    return rebuildTrades(store, id);
  });
}

/**
 * Deletes an account with its fills, trades, trade annotations and screenshots, ledger and import
 * history.
 */
export function deleteAccount(store: Store, id: string): void {
  store.tx(() => {
    const tradeIds = store.trades.where('accountId', id).map((t) => t.id);
    store.annotations.deleteWhereIn('tradeId', tradeIds);
    store.screenshots.deleteWhereIn('tradeId', tradeIds);
    store.trades.deleteWhere('accountId', id);
    store.fills.deleteWhere('accountId', id);
    store.ledger.deleteWhere('accountId', id);
    store.importBatches.deleteWhere('accountId', id);
    store.accounts.delete(id);
  });
}

export function addLedgerEntry(store: Store, entry: Omit<LedgerEntry, 'id'>): LedgerEntry {
  const row: LedgerEntry = { ...entry, id: newId() };
  store.ledger.insert(row);
  return row;
}

/** Deletes a ledger entry the user recorded (entries from imports go with their import). */
export function deleteLedgerEntry(store: Store, id: string): void {
  const row = store.ledger.get(id);
  if (row && !row.batchId) store.ledger.delete(id);
}

/** Rebuilds the trades of every account (e.g. after editing instrument specs). */
export function rebuildAllTrades(store: Store): void {
  store.tx(() => {
    for (const a of store.accounts.all()) rebuildTrades(store, a.id);
  });
}
