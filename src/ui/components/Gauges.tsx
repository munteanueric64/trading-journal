/** Small SVG figures for the KPI cards. Counts are always printed next to them. */

const R = 34;
const STROKE = 8;
/** Gap between the two arcs, in degrees. */
const GAP = 4;

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy - r * Math.sin(rad)];
}

/** Arc from `from` to `to` degrees (counter-clockwise on screen = decreasing angle here). */
function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  const large = Math.abs(from - to) > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/** Splits `total` degrees between good and bad, leaving a gap when both are present. */
function split(good: number, bad: number, total: number): [number, number] {
  const sum = good + bad;
  if (sum === 0) return [0, 0];
  if (good === 0) return [0, total];
  if (bad === 0) return [total, 0];
  const usable = total - GAP;
  const g = Math.min(Math.max((good / sum) * usable, 2), usable - 2);
  return [g, usable - g];
}

/** Half-circle gauge: good share from the left (green), bad share on the right (red). */
export function SemiGauge(props: { good: number; neutral?: number; bad: number; label: string }) {
  const { good, bad, neutral = 0 } = props;
  const cx = 44;
  const cy = 42;
  const [g, b] = split(good, bad, 180);
  return (
    <div class="gauge">
      <svg width="88" height="50" viewBox="0 0 88 50" role="img" aria-label={props.label}>
        <path d={arc(cx, cy, R, 180, 0)} class="gauge-track" stroke-width={STROKE} />
        {g > 0 && (
          <path d={arc(cx, cy, R, 180, 180 - g)} class="gauge-good" stroke-width={STROKE} />
        )}
        {b > 0 && <path d={arc(cx, cy, R, b, 0)} class="gauge-bad" stroke-width={STROKE} />}
      </svg>
      <div class="gauge-counts" aria-hidden="true">
        <span class="profit">{good}</span>
        <span class="muted">{neutral}</span>
        <span class="loss">{bad}</span>
      </div>
    </div>
  );
}

/** Ring split between gross profit (green) and gross loss (red). */
export function Donut(props: { good: number; bad: number; label: string }) {
  const cx = 26;
  const cy = 26;
  const r = 20;
  const [g, b] = split(props.good, props.bad, 360);
  // Full circles cannot be drawn with one arc: use a circle element when one side is empty.
  return (
    <svg width="52" height="52" viewBox="0 0 52 52" role="img" aria-label={props.label}>
      <circle cx={cx} cy={cy} r={r} class="gauge-track" stroke-width={7} fill="none" />
      {g >= 360 && <circle cx={cx} cy={cy} r={r} class="gauge-good" stroke-width={7} fill="none" />}
      {b >= 360 && <circle cx={cx} cy={cy} r={r} class="gauge-bad" stroke-width={7} fill="none" />}
      {g > 0 && g < 360 && (
        <path d={arc(cx, cy, r, 90, 90 - g)} class="gauge-good" stroke-width={7} />
      )}
      {b > 0 && b < 360 && (
        <path
          d={arc(cx, cy, r, 90 - g - GAP, 90 - g - GAP - b)}
          class="gauge-bad"
          stroke-width={7}
        />
      )}
    </svg>
  );
}

/** Two bars sized by the average win and the average loss, with their values. */
export function RatioBars(props: { win: number; loss: number; winText: string; lossText: string }) {
  const max = Math.max(props.win, Math.abs(props.loss), 1e-9);
  const w = (v: number) => `${Math.max((Math.abs(v) / max) * 100, 4)}%`;
  return (
    <div class="ratio-bars">
      <div class="ratio-track">
        <span class="ratio-good" style={{ width: w(props.win) }} />
      </div>
      <div class="ratio-track">
        <span class="ratio-bad" style={{ width: w(props.loss) }} />
      </div>
      <div class="ratio-values">
        <span class="profit">{props.winText}</span>
        <span class="loss">{props.lossText}</span>
      </div>
    </div>
  );
}
