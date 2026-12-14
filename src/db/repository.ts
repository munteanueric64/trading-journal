import { applyCommissionSchedule } from '../domain/commissions';
import { buildSpecIndex } from '../domain/instruments';
import { pairFills, type PairingWarning } from '../domain/pairing';
import { CME_TRADING_DAY, tradingDay } from '../domain/tradingDay';
import type { Account, Fill, ImportBatch, ImportSource, LedgerEntry } from '../domain/types';
import type { JournalDB, StoredFill, StoredTrade } from './schema';

/** Fill as produced by an importer, before it is attached to an account. */
export type ImportedFill = Omit<Fill, 'id' | 'accountId'>;

/** Ledger entry as produced by an importer (e.g. MT5 balance deals). */
export type ImportedLedgerEntry = Omit<LedgerEntry, 'id' | 'accountId' | 'batchId'> & {
  externalId: string;
};

export function newId(): string {
  return crypto.randomUUID();
}

/** Deterministic fill id: the same execution imported twice gets the same id. */
export function makeFillId(accountId: string, source: ImportSource, externalId: string): string {
  return `${accountId}|${source}|${externalId}`;
}

export type NewAccount = Omit<Account, 'id' | 'createdAt'>;

export async function createAccount(db: JournalDB, input: NewAccount): Promise<Account> {
  const account: Account = { ...input, id: newId(), createdAt: Date.now() };
  await db.accounts.add(account);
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
export async function importFills(db: JournalDB, request: ImportRequest): Promise<ImportResult> {
  const { accountId, source } = request;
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

  const batch = await db.transaction('rw', db.fills, db.importBatches, db.ledger, async () => {
    const ids = [...unique.keys()];
    const existing = await db.fills.bulkGet(ids);
    const fresh = ids.filter((_, i) => existing[i] === undefined).map((id) => unique.get(id)!);
    await db.fills.bulkAdd(fresh);

    const existingLedger = await db.ledger.bulkGet(ledgerRows.map((e) => e.id));
    await db.ledger.bulkAdd(ledgerRows.filter((_, i) => existingLedger[i] === undefined));

    const b: ImportBatch = {
      id: batchId,
      accountId,
      source,
      fileName: request.fileName,
      importedAt: Date.now(),
      totalFills: request.fills.length,
      addedFills: fresh.length,
      duplicateFills: request.fills.length - fresh.length,
    };
    await db.importBatches.add(b);
    return b;
  });

  const warnings = await rebuildTrades(db, accountId);
  return { batch, warnings };
}

/** Removes everything an import added and rebuilds the account's trades. */
export async function undoImport(db: JournalDB, batchId: string): Promise<void> {
  const batch = await db.importBatches.get(batchId);
  if (!batch) return;
  await db.transaction('rw', db.fills, db.ledger, db.importBatches, async () => {
    await db.fills.where('batchId').equals(batchId).delete();
    await db.ledger.where('batchId').equals(batchId).delete();
    await db.importBatches.delete(batchId);
  });
  await rebuildTrades(db, batch.accountId);
}

/** Recomputes all trades of an account from its fills. Annotations are untouched. */
export async function rebuildTrades(db: JournalDB, accountId: string): Promise<PairingWarning[]> {
  const account = await db.accounts.get(accountId);
  if (!account) throw new Error(`Unknown account ${accountId}`);

  const [fills, specs] = await Promise.all([
    db.fills.where('accountId').equals(accountId).toArray(),
    db.instruments.toArray(),
  ]);
  const priced = applyCommissionSchedule(fills, account.commissions);
  const { trades, warnings } = pairFills(priced, {
    strategy: account.pairing,
    specs: buildSpecIndex(specs),
  });

  const dayOptions =
    account.tradingDay === 'cme'
      ? CME_TRADING_DAY
      : {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          rolloverHour: 0,
        };
  const stored: StoredTrade[] = trades.map((t) => ({
    ...t,
    tradingDay: tradingDay(t.openTime, dayOptions),
  }));

  await db.transaction('rw', db.trades, async () => {
    await db.trades.where('accountId').equals(accountId).delete();
    await db.trades.bulkPut(stored);
  });
  return warnings;
}

/** Updates an account and rebuilds its trades (commissions, pairing or trading day may change). */
export async function updateAccount(
  db: JournalDB,
  id: string,
  changes: Partial<NewAccount>,
): Promise<PairingWarning[]> {
  await db.accounts.update(id, changes);
  return rebuildTrades(db, id);
}

/**
 * Deletes an account with its fills, trades, trade annotations and screenshots, ledger and import
 * history.
 */
export async function deleteAccount(db: JournalDB, id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.accounts, db.fills, db.trades, db.annotations, db.screenshots, db.ledger, db.importBatches],
    async () => {
      const tradeIds = await db.trades.where('accountId').equals(id).primaryKeys();
      await db.annotations.bulkDelete(tradeIds);
      await db.screenshots.where('tradeId').anyOf(tradeIds).delete();
      await db.trades.where('accountId').equals(id).delete();
      await db.fills.where('accountId').equals(id).delete();
      await db.ledger.where('accountId').equals(id).delete();
      await db.importBatches.where('accountId').equals(id).delete();
      await db.accounts.delete(id);
    },
  );
}

export async function addLedgerEntry(
  db: JournalDB,
  entry: Omit<LedgerEntry, 'id'>,
): Promise<LedgerEntry> {
  const row: LedgerEntry = { ...entry, id: newId() };
  await db.ledger.add(row);
  return row;
}

/** Rebuilds the trades of every account (e.g. after editing instrument specs). */
export async function rebuildAllTrades(db: JournalDB): Promise<void> {
  for (const id of await db.accounts.toCollection().primaryKeys()) await rebuildTrades(db, id);
}
