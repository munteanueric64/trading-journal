const moneyFormatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(
  value: number | null | undefined,
  currency = 'USD',
  signed = false,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const key = `${currency}|${signed}`;
  let f = moneyFormatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      signDisplay: signed ? 'exceptZero' : 'auto',
    });
    moneyFormatters.set(key, f);
  }
  return f.format(value);
}

export function formatNumber(value: number | null | undefined, maxDigits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '−∞';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxDigits }).format(value);
}

export function formatPercent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

/** `14 Dec 2026, 10:35` in the given (default: browser) timezone. */
export function formatDateTime(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).format(ms);
}

export function formatTime(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).format(ms);
}

/** `1h 05m`, `3m 20s`, `45s`. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

/** CSS class for a P&L value. */
export function pnlClass(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return '';
  return value > 0 ? 'profit' : 'loss';
}

/** Price with sensible precision: FX-like prices (< 10) keep 5 decimals, others 2. */
export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return formatNumber(value, Math.abs(value) < 10 ? 5 : 2);
}

/** R-multiple like `+1.49R` / `−0.5R`. */
export function formatR(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = formatNumber(Math.abs(value));
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${abs}R`;
}
