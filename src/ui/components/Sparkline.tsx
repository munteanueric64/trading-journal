/** Minimal inline SVG line chart for an equity curve (full charts come with Chart.js later). */
export function Sparkline({ values, height = 48 }: { values: readonly number[]; height?: number }) {
  if (values.length < 2) return null;
  const width = 300;
  const series = [0, ...values];
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const x = (i: number) => (i / (series.length - 1)) * width;
  const y = (v: number) => height - ((v - min) / span) * (height - 4) - 2;
  const points = series.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = series[series.length - 1]!;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      preserveAspectRatio="none"
      role="img"
      aria-label="Equity curve"
    >
      <line x1="0" x2={width} y1={y(0)} y2={y(0)} stroke="var(--border)" stroke-dasharray="3 3" />
      <polyline
        points={points}
        fill="none"
        stroke={last >= 0 ? 'var(--profit)' : 'var(--loss)'}
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  );
}
