import { motiveWaveImporter } from './motivewave';
import { mt5ReportImporter } from './mt5Report';
import type { ImportFile, Importer } from './types';

export const IMPORTERS: readonly Importer[] = [motiveWaveImporter, mt5ReportImporter];

export function detectImporter(file: ImportFile): Importer | undefined {
  return IMPORTERS.find((i) => i.detect(file));
}
