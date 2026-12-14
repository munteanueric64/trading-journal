import type { ImportSource } from '../domain/types';

export function newId(): string {
  return crypto.randomUUID();
}

/** Deterministic fill id: the same execution imported twice gets the same id. */
export function makeFillId(accountId: string, source: ImportSource, externalId: string): string {
  return `${accountId}|${source}|${externalId}`;
}
