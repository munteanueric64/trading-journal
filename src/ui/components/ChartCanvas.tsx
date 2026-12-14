import type { ChartConfiguration, ChartType } from 'chart.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { resolvedTheme } from '../theme';

export interface ChartColors {
  text: string;
  muted: string;
  grid: string;
  surface: string;
  accent: string;
  profit: string;
  loss: string;
}

/** Reads the current theme's colors from the CSS custom properties. */
export function chartColors(): ChartColors {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    text: v('--text'),
    muted: v('--muted'),
    grid: v('--border'),
    surface: v('--surface'),
    accent: v('--accent'),
    profit: v('--profit'),
    loss: v('--loss'),
  };
}

/** `#rrggbb` → `rgba(r,g,b,alpha)`. */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((h) => parseInt(h, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * A Chart.js chart. `build` gets the theme colors and returns the configuration; the chart is
 * rebuilt when `deps` or the theme change. Chart.js itself is loaded on first use.
 */
export function ChartCanvas<T extends ChartType>(props: {
  build: (colors: ChartColors) => ChartConfiguration<T>;
  deps: readonly unknown[];
  height?: number;
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const theme = resolvedTheme.value;

  useEffect(() => {
    let chart: { destroy(): void } | undefined;
    let cancelled = false;
    import('../charts/chartjs')
      .then(({ Chart, crosshair }) => {
        if (cancelled || !canvas.current) return;
        const config = props.build(chartColors());
        if (config.type === 'line')
          config.plugins = [...(config.plugins ?? []), crosshair as never];
        chart = new Chart(canvas.current, config as never);
      })
      .catch((e: unknown) => {
        console.error('Chart failed to load', e);
        setFailed(true);
      });
    return () => {
      cancelled = true;
      chart?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...props.deps, theme]);

  if (failed) return <p class="muted small">The chart could not be loaded.</p>;
  return (
    <div class="chart" style={{ height: `${props.height ?? 240}px` }}>
      <canvas ref={canvas} role="img" aria-label={props.label} />
    </div>
  );
}
