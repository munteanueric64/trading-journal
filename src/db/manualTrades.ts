import {
  buildManualFills,
  manualExternalId,
  manualKeyOf,
  manualTradeFromFills,
  type ManualTradeInput,
} from '../domain/manualTrade';
import { saveAnnotation, type AnnotationInput } from './annotations';
import { importFills, makeFillId, newId, undoImport } from './repository';
import type { JournalDB } from './schema';

export interface SaveManualTradeRequest {
  accountId: string;
  input: ManualTradeInput;
  /** Key of the manual trade being edited; omitted for a new one. */
  key?: string;
  /** Journal fields saved with a new trade. */
  annotation?: AnnotationInput;
  screenshots?: readonly Blob[];
}

export interface SaveManualTradeResult {
  key: string;
  /** Id of the trade the entry ended up in (a manual entry that overlaps an imported trade of the same symbol is merged into it). */
  tradeId: string | undefined;
}

function batchIdsOf(db: JournalDB, accountId: string, key: string): Promise<string[]> {
  const ids = (['open', 'close'] as const).map((leg) =>
    makeFillId(accountId, 'manual', manualExternalId(key, leg)),
  );
  return db.fills
    .bulkGet(ids)
    .then((rows) => [...new Set(rows.flatMap((f) => (f?.batchId ? [f.batchId] : [])))]);
}

/** Finds the trade that contains the manual entry fill. */
async function tradeIdOf(
  db: JournalDB,
  accountId: string,
  key: string,
): Promise<string | undefined> {
  const fillId = makeFillId(accountId, 'manual', manualExternalId(key, 'open'));
  if (await db.trades.get(fillId)) return fillId;
  const trade = await db.trades
    .where('accountId')
    .equals(accountId)
    .filter((t) => t.executions.some((e) => e.fillId === fillId))
    .first();
  return trade?.id;
}

/**
 * Stores a manual trade as an import of its own (so it shows in the import history and can be
 * undone). Editing replaces the fills but keeps the key, so the trade id and its journal stay.
 */
export async function saveManualTrade(
  db: JournalDB,
  request: SaveManualTradeRequest,
): Promise<SaveManualTradeResult> {
  const { accountId, input } = request;
  const key = request.key ?? newId();
  if (request.key) {
    for (const batchId of await batchIdsOf(db, accountId, key)) await undoImport(db, batchId);
  }
  const specs = await db.instruments.toCollection().primaryKeys();
  const fills = buildManualFills(input, key, specs);
  const first = fills[0]!;
  await importFills(db, {
    accountId,
    source: 'manual',
    fileName: `Manual: ${first.symbol} ${input.direction} ${input.qty}`,
    fills,
  });
  const tradeId = await tradeIdOf(db, accountId, key);
  if (tradeId && request.annotation) await saveAnnotation(db, tradeId, request.annotation);
  if (tradeId && request.screenshots?.length) {
    const now = Date.now();
    await db.screenshots.bulkAdd(
      request.screenshots.map((blob, i) => ({ id: newId(), tradeId, blob, createdAt: now + i })),
    );
  }
  return { key, tradeId };
}

/** Loads a manual trade for editing, given the id of the trade it starts. */
export async function loadManualTrade(
  db: JournalDB,
  tradeId: string,
): Promise<{ accountId: string; key: string; input: ManualTradeInput } | undefined> {
  const trade = await db.trades.get(tradeId);
  const key = trade && manualKeyOf(trade.executions[0]?.fillId ?? '');
  if (!trade || !key) return undefined;
  const fills = await db.fills.bulkGet(
    (['open', 'close'] as const).map((leg) =>
      makeFillId(trade.accountId, 'manual', manualExternalId(key, leg)),
    ),
  );
  const input = manualTradeFromFills(fills.flatMap((f) => (f ? [f] : [])));
  return input && { accountId: trade.accountId, key, input };
}

/** Deletes a manual trade with its journal and screenshots. */
export async function deleteManualTrade(
  db: JournalDB,
  accountId: string,
  key: string,
): Promise<void> {
  const tradeId = await tradeIdOf(db, accountId, key);
  for (const batchId of await batchIdsOf(db, accountId, key)) await undoImport(db, batchId);
  if (tradeId && !(await db.trades.get(tradeId))) {
    await db.transaction('rw', db.annotations, db.screenshots, async () => {
      await db.annotations.delete(tradeId);
      await db.screenshots.where('tradeId').equals(tradeId).delete();
    });
  }
}
