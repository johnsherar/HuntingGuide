/** Tiny trend line for a stat tile: accent line, marker on the latest value. */
interface Props {
  values: (number | null)[];
  width?: number;
  height?: number;
  label: string;
}

export function Sparkline({ values, width = 96, height = 28, label }: Props) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (pts.length < 2) return null;
  const lo = Math.min(...pts.map((p) => p[1]));
  const hi = Math.max(...pts.map((p) => p[1]));
  const pad = 4;
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo || 1)) * (height - pad * 2);
  const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  return (
    <svg className="sparkline tone-accent" width={width} height={height} role="img" aria-label={label}>
      <path className="series-line" d={d} />
      <circle className="marker tone-accent" cx={x(last[0])} cy={y(last[1])} r={3.5} />
    </svg>
  );
}
