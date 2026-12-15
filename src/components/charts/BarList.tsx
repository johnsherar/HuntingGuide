/**
 * Ranked horizontal bars (one hue): label, thin bar with a rounded data end,
 * value. Hovering a row shows a tooltip with the full detail.
 */
import { useState } from 'react';

export interface BarItem {
  key: string;
  label: string;
  value: number;
  /** Extra line for the tooltip, e.g. a scientific name. */
  detail?: string;
}

interface Props {
  title: string;
  items: BarItem[];
  format: (v: number) => string;
  /** Unit word for the tooltip, e.g. "observations". */
  unit: string;
}

export function BarList({ title, items, format, unit }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <figure className="chart barlist">
      <figcaption className="chart-title">{title}</figcaption>
      <ul className="barlist-rows">
        {items.map((item) => (
          <li
            key={item.key}
            className={`barlist-row${hover === item.key ? ' is-hover' : ''}`}
            onPointerEnter={() => setHover(item.key)}
            onPointerLeave={() => setHover(null)}
          >
            <span className="barlist-label">{item.label}</span>
            <span className="barlist-track" aria-hidden="true">
              <span className="barlist-bar" style={{ width: `${Math.max(2, (item.value / max) * 100)}%` }} />
            </span>
            <span className="barlist-value">{format(item.value)}</span>
            {hover === item.key && (
              <span className="chart-tooltip barlist-tooltip" role="status">
                <span className="tooltip-value">
                  {format(item.value)} {unit}
                </span>
                <span className="tooltip-label">{item.label}</span>
                {item.detail && <span className="tooltip-label tooltip-detail">{item.detail}</span>}
              </span>
            )}
          </li>
        ))}
      </ul>
    </figure>
  );
}
