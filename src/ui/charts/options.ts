import type { Unit } from '../../app/dashboard';
import type { ChartColors } from '../components/ChartCanvas';
import { formatMoney, formatR } from '../format';

/** A value in the dashboard unit: money (signed) or R. */
export function formatValue(value: number, unit: Unit, currency: string): string {
  return unit === 'R' ? formatR(value) : formatMoney(value, currency, true);
}

/** Axis ticks: whole currency (compact from 10,000) or R. */
export function axisValue(value: number | string, unit: Unit, currency: string): string {
  const n = Number(value);
  if (unit === 'R') return `${n}R`;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    notation: Math.abs(n) >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: 0,
  }).format(n);
}

/** Shared Chart.js options: no legend (one series), recessive grid, themed tooltip. */
export function baseOptions(c: ChartColors, unit: Unit, currency: string, tooltip: object) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false as const,
    interaction: { mode: 'index' as const, intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: c.surface,
        titleColor: c.muted,
        bodyColor: c.text,
        borderColor: c.grid,
        borderWidth: 1,
        padding: 10,
        displayColors: false,
        bodyFont: { weight: 'bold' as const },
        ...tooltip,
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { color: c.grid },
        ticks: { color: c.muted, maxRotation: 0, autoSkip: true, autoSkipPadding: 16 },
      },
      y: {
        grid: { color: c.grid, lineWidth: 1 },
        border: { display: false },
        ticks: {
          color: c.muted,
          maxTicksLimit: 6,
          callback: (v: number | string) => axisValue(v, unit, currency),
        },
      },
    },
  };
}
