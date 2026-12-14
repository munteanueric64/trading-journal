import type { CommissionSchedule, Fill } from './types';

/**
 * Applies a per-side commission schedule to fills whose source does not report commissions.
 * Fills with reported commissions are returned unchanged.
 */
export function applyCommissionSchedule(
  fills: readonly Fill[],
  schedule: CommissionSchedule,
): Fill[] {
  const byRoot = new Map(
    Object.entries(schedule).map(([root, rate]) => [root.toUpperCase(), rate]),
  );
  return fills.map((fill) => {
    if (fill.commissionReported) return fill;
    const rate = byRoot.get(fill.root.toUpperCase()) ?? 0;
    return { ...fill, commission: rate * fill.qty };
  });
}
