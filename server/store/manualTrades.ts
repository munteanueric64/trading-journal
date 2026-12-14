import { makeFillId, newId } from '../../src/app/ids';
import type { AnnotationInput } from '../../src/app/annotation';
import {
  buildManualFills,
  manualExternalId,
  manualKeyOf,
  manualTradeFromFills,
  type ManualTradeInput,
} from '../../src/domain/manualTrade';
import type { Store } from '../schema';
import { saveAnnotation } from './annotations';
import { importFills, undoImport } from './repository';

export interface SaveManualTradeRequest {
  accountId: string;
  input: ManualTradeInput;
  /** Key of the manual trade being edited; omitted for a new one. */
  key?: string;
  /** Journal fields saved with a new trade. */
  annotation?: AnnotationInput;
}

export interface SaveManualTradeResult {
  key: string;
  /** Trade the entry ended up in (an entry overlapping an imported trade of the same symbol is merged into it). */
  tradeId: string | undefined;
}

function fillIds(accountId: string, key: string): string[] {
  return (['open', 'close'] as const).map((leg) =>
    makeFillId(accountId, 'manual', manualExternalId(key, leg)),
  );
}

function batchIdsOf(store: Store, accountId: string, key: string): string[] {
  return [
    ...new Set(store.fills.getMany(fillIds(accountId, key)).flatMap((f) => (f ? [f.batchId] : []))),
  ];
}

/** Finds the trade that contains the manual entry fill. */
export function tradeIdOf(store: Store, accountId: string, key: string): string | undefined {
  const fillId = fillIds(accountId, key)[0]!;
  if (store.trades.get(fillId)) return fillId;
  return store.trades
    .where('accountId', accountId)
    .find((t) => t.executions.some((e) => e.fillId === fillId))?.id;
}

/**
 * Stores a manual trade as an import of its own (so it shows in the import history and can be
 * undone). Editing replaces the fills but keeps the key, so the trade id and its journal stay.
 * Screenshots are uploaded separately once the trade id is known.
 */
export function saveManualTrade(
  store: Store,
  request: SaveManualTradeRequest,
): SaveManualTradeResult {
  const { accountId, input } = request;
  const key = request.key ?? newId();
  return store.tx(() => {
    if (request.key) {
      for (const batchId of batchIdsOf(store, accountId, key)) undoImport(store, batchId);
    }
    const roots = store.instruments.all().map((s) => s.root);
    const fills = buildManualFills(input, key, roots);
    importFills(store, {
      accountId,
      source: 'manual',
      fileName: `Manual: ${fills[0]!.symbol} ${input.direction} ${input.qty}`,
      fills,
    });
    const tradeId = tradeIdOf(store, accountId, key);
    if (tradeId && request.annotation) saveAnnotation(store, tradeId, request.annotation);
    return { key, tradeId };
  });
}

/** Loads a manual trade for editing, given the id of the trade it starts. */
export function loadManualTrade(
  store: Store,
  tradeId: string,
): { accountId: string; key: string; input: ManualTradeInput } | undefined {
  const trade = store.trades.get(tradeId);
  const key = trade && manualKeyOf(trade.executions[0]?.fillId ?? '');
  if (!trade || !key) return undefined;
  const fills = store.fills.getMany(fillIds(trade.accountId, key)).flatMap((f) => (f ? [f] : []));
  const input = manualTradeFromFills(fills);
  return input && { accountId: trade.accountId, key, input };
}

/** Deletes a manual trade with its journal and screenshots. */
export function deleteManualTrade(store: Store, accountId: string, key: string): void {
  store.tx(() => {
    const tradeId = tradeIdOf(store, accountId, key);
    for (const batchId of batchIdsOf(store, accountId, key)) undoImport(store, batchId);
    if (tradeId && !store.trades.get(tradeId)) {
      store.annotations.delete(tradeId);
      store.screenshots.deleteWhere('tradeId', tradeId);
    }
  });
}
