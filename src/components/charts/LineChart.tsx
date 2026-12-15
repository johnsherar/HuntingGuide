/**
 * Time-series line chart (SVG): hairline grid, 2px lines, crosshair with a
 * tooltip, optional night shading and "now" marker. Hover can be shared across
 * small multiples through `hoverIndex` / `onHover`. Colors come from CSS
 * classes so light and dark themes each use their own steps.
 */
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { useElementWidth } from '../../lib/hooks.ts';

export type Tone = 'accent' | 'muted' | 'second';

export interface LineSeries {
  key: string;
  label: string;
  values: (number | null)[];
  tone: Tone;
  /** Soft fill under the line (single-series magnitude charts only). */
  area?: boolean;
}

export interface Band {
  start: number;
  end: number;
}

interface Props {
  title: string;
  /** Unit shown after the title, e.g. "°F". */
  unit?: string;
  times: number[];
  series: LineSeries[];
  format: (v: number) => string;
  /** Axis tick label format (defaults to `format`). */
  tickFormat?: (v: number) => string;
  xTicks: number[];
  xTickFormat: (t: number) => string;
  tooltipTime: (t: number) => string;
  hoverIndex: number | null;
  onHover: (i: number | null) => void;
  height?: number;
  /** Force the y-domain to include these values. */
  include?: number[];
  /** Clamp the y-domain. */
  clamp?: [number, number];
  bands?: Band[];
  bandLabel?: string;
  now?: number;
  /** Label line ends (used when there are 2+ series). */
  endLabels?: boolean;
  /** Right margin in px; charts in one small-multiples group should share it so their time axes line up. */
  rightMargin?: number;
}

export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  const start = Math.floor(min / step + 1e-9) * step;
  const end = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}

/** Index of the time nearest to t (times sorted ascending). */
function nearestIndex(times: number[], t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < t) lo = mid;
    else hi = mid;
  }
  return Math.abs(times[lo] - t) <= Math.abs(times[hi] - t) ? lo : hi;
}

function pathFor(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  return d;
}

function areaFor(values: (number | null)[], x: (i: number) => number, y: (v: number) => number, y0: number): string {
  let d = '';
  let run: number[] = [];
  const flush = () => {
    if (run.length > 1) {
      d += `M${x(run[0]).toFixed(1)},${y0.toFixed(1)}`;
      for (const i of run) d += `L${x(i).toFixed(1)},${y(values[i]!).toFixed(1)}`;
      d += `L${x(run[run.length - 1]).toFixed(1)},${y0.toFixed(1)}Z`;
    }
    run = [];
  };
  values.forEach((v, i) => (v == null ? flush() : run.push(i)));
  flush();
  return d;
}

export function LineChart(props: Props) {
  const { title, unit, times, series, format, xTicks, xTickFormat, tooltipTime, hoverIndex, onHover, bands, now } = props;
  const tickFormat = props.tickFormat ?? format;
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(wrapRef);
  const [inside, setInside] = useState(false);
  const plotH = props.height ?? 96;
  const margin = { top: 10, right: props.rightMargin ?? (props.endLabels ? 74 : 12), bottom: 22, left: 40 };
  const innerW = Math.max(40, width - margin.left - margin.right);
  const totalH = plotH + margin.top + margin.bottom;

  const { ticks, y, x } = useMemo(() => {
    const vals = series.flatMap((s) => s.values.filter((v): v is number => v != null));
    let lo = Math.min(...vals, ...(props.include ?? []));
    let hi = Math.max(...vals, ...(props.include ?? []));
    if (props.clamp) {
      lo = Math.max(props.clamp[0], lo);
      hi = Math.min(props.clamp[1], hi);
    }
    const t = niceTicks(lo, hi, plotH < 80 ? 2 : 3);
    const d0 = t[0];
    const d1 = t[t.length - 1];
    const t0 = times[0];
    const t1 = times[times.length - 1] ?? t0 + 1;
    return {
      ticks: t,
      y: (v: number) => margin.top + plotH - ((v - d0) / (d1 - d0 || 1)) * plotH,
      x: (t: number) => margin.left + ((t - t0) / (t1 - t0 || 1)) * innerW,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, times, plotH, innerW, margin.left, margin.top, props.include, props.clamp]);

  const xi = (i: number) => x(times[i]);
  const baseY = margin.top + plotH;

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const t = times[0] + (px / rect.width) * (times[times.length - 1] - times[0]);
    onHover(nearestIndex(times, t));
  };

  // End labels in the right margin, nudged apart so they never overlap. A line that stops
  // early (measured values up to now) is labeled just past its end, below the "Now" label.
  type EndLabel = { key: string; label: string; y: number; x: number; inline: boolean };
  const ends: EndLabel[] = props.endLabels
    ? series
        .map((s) => {
          let i = s.values.length - 1;
          while (i >= 0 && s.values[i] == null) i--;
          return i >= 0 ? { key: s.key, label: s.label, y: y(s.values[i]!), x: xi(i), inline: i < times.length - 1 } : null;
        })
        .filter((v): v is EndLabel => v != null)
        .sort((a, b) => a.y - b.y)
    : [];
  const edge = ends.filter((e) => !e.inline);
  for (let i = 1; i < edge.length; i++) if (edge[i].y - edge[i - 1].y < 13) edge[i].y = edge[i - 1].y + 13;

  const hx = hoverIndex != null && hoverIndex < times.length ? xi(hoverIndex) : null;
  const tipLeft = hx != null && hx > width * 0.6;
  const summary = series
    .map((s) => {
      const v = s.values.filter((n): n is number => n != null);
      return v.length ? `${s.label}: ${format(Math.min(...v))} to ${format(Math.max(...v))}` : '';
    })
    .join('; ');

  return (
    <figure className="chart">
      <figcaption className="chart-title">
        {title}
        {unit && <span className="chart-unit"> {unit}</span>}
      </figcaption>
      {series.length > 1 && (
        <div className="chart-legend" aria-hidden="true">
          {series.map((s) => (
            <span key={s.key} className="legend-item">
              <svg width="18" height="8" className={`tone-${s.tone}`}>
                <line x1="1" x2="17" y1="4" y2="4" className="series-line" />
              </svg>
              {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="chart-wrap" ref={wrapRef}>
        <svg width={width} height={totalH} role="img" aria-label={`${title}. ${summary}`}>
          {bands?.map((b, i) => {
            const x0 = Math.max(margin.left, x(b.start));
            const x1 = Math.min(margin.left + innerW, x(b.end));
            return x1 > x0 ? <rect key={i} className="chart-band" x={x0} y={margin.top} width={x1 - x0} height={plotH} /> : null;
          })}
          {ticks.map((t) => (
            <g key={t}>
              <line className="chart-grid" x1={margin.left} x2={margin.left + innerW} y1={y(t)} y2={y(t)} />
              <text className="chart-tick" x={margin.left - 6} y={y(t)} dy="0.32em" textAnchor="end">
                {tickFormat(t)}
              </text>
            </g>
          ))}
          <line className="chart-baseline" x1={margin.left} x2={margin.left + innerW} y1={baseY} y2={baseY} />
          {xTicks.map((t) => (
            <g key={t}>
              <line className="chart-xtick" x1={x(t)} x2={x(t)} y1={baseY} y2={baseY + 4} />
              <text className="chart-tick" x={x(t)} y={baseY + 15} textAnchor="middle">
                {xTickFormat(t)}
              </text>
            </g>
          ))}
          {now != null && now >= times[0] && now <= times[times.length - 1] && (
            <g>
              <line className="chart-now" x1={x(now)} x2={x(now)} y1={margin.top} y2={baseY} />
              <text className="chart-now-label" x={x(now) + 3} y={margin.top + 8}>
                Now
              </text>
            </g>
          )}
          {series.map((s) => (
            <g key={s.key} className={`tone-${s.tone}`}>
              {s.area && <path className="series-area" d={areaFor(s.values, xi, y, baseY)} />}
              <path className="series-line" d={pathFor(s.values, xi, y)} />
            </g>
          ))}
          {ends.map((e) =>
            e.inline ? (
              <text key={e.key} className="chart-end-label halo" x={e.x + 6} y={Math.max(margin.top + 22, e.y)} dy="0.32em">
                {e.label}
              </text>
            ) : (
              <text key={e.key} className="chart-end-label" x={margin.left + innerW + 6} y={e.y} dy="0.32em">
                {e.label}
              </text>
            ),
          )}
          {hx != null && (
            <g className="chart-crosshair">
              <line x1={hx} x2={hx} y1={margin.top} y2={baseY} />
              {series.map((s) => {
                const v = s.values[hoverIndex!];
                return v == null ? null : <circle key={s.key} className={`marker tone-${s.tone}`} cx={hx} cy={y(v)} r={4} />;
              })}
            </g>
          )}
          <rect
            className="chart-hit"
            x={margin.left}
            y={0}
            width={innerW}
            height={totalH}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerEnter={() => setInside(true)}
            onPointerLeave={() => {
              setInside(false);
              onHover(null);
            }}
          />
        </svg>
        {inside && hx != null && (
          <div
            className="chart-tooltip"
            style={tipLeft ? { right: width - hx + 10, top: margin.top } : { left: hx + 10, top: margin.top }}
            role="status"
          >
            <div className="tooltip-time">{tooltipTime(times[hoverIndex!])}</div>
            {series.map((s) => {
              const v = s.values[hoverIndex!];
              return (
                <div key={s.key} className="tooltip-row">
                  <svg width="12" height="8" className={`tone-${s.tone}`} aria-hidden="true">
                    <line x1="1" x2="11" y1="4" y2="4" className="series-line" />
                  </svg>
                  <span className="tooltip-value">{v == null ? '—' : format(v)}</span>
                  {series.length > 1 && <span className="tooltip-label">{s.label}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </figure>
  );
}
