/**
 * Rounds a currency amount to cents, avoiding binary floating point artefacts
 * such as 0.1 + 0.2 = 0.30000000000000004.
 */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Sums currency amounts and rounds the result to cents. */
export function sumMoney(values: readonly number[]): number {
  return roundMoney(values.reduce((acc, v) => acc + v, 0));
}
