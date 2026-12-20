import { useState } from 'react';
import { DROUGHT_COLORS, DROUGHT_LABELS, MAP_CLASS_LABELS, MAP_CLASS_ORDER, type MapClass } from '../lib/colors.ts';
import { fmt0 } from '../lib/format.ts';
import { DEMAND_LEVELS } from '../lib/pressure.ts';
import { DETAIL_LABELS, FACILITY_GLYPHS, zoneLabel, type OverlayState } from '../lib/mapStyle.ts';

interface Props {
  overlays: OverlayState;
  counts: Record<MapClass, number>;
  /** Places at each local-demand level 1–5 (index 0 = no estimate, 6 = closed). */
  pressureCounts: number[];
  collapsedByDefault: boolean;
  /** True when the map is zoomed in far enough to draw TPWD unit details. */
  detailsVisible: boolean;
}

export function Legend({ overlays, counts, pressureCounts, collapsedByDefault, detailsVisible }: Props) {
  const [open, setOpen] = useState(!collapsedByDefault);
  const classes = MAP_CLASS_ORDER.filter((c) => counts[c] > 0);
  return (
    <div className={`legend map-card${open ? '' : ' is-collapsed'}`}>
      <button type="button" className="legend-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        Legend <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="legend-body">
          {overlays.pressure ? (
            <>
              <div className="legend-title">Hunting pressure (local demand)</div>
              <ul className="legend-list" aria-label="Hunting pressure">
                {[5, 4, 3, 2, 1].map((lvl) => (
                  <li key={lvl}>
                    <span className={`swatch pr-${lvl}`} aria-hidden="true" />
                    <span className="legend-label">{DEMAND_LEVELS[lvl - 1]}</span>
                    <span className="legend-count">{fmt0(pressureCounts[lvl])}</span>
                  </li>
                ))}
                {pressureCounts[0] > 0 && (
                  <li>
                    <span className="swatch cls-unknown" aria-hidden="true" />
                    <span className="legend-label">No estimate (drawn hunts only or not verified)</span>
                    <span className="legend-count">{fmt0(pressureCounts[0])}</span>
                  </li>
                )}
                {pressureCounts[6] > 0 && (
                  <li>
                    <span className="swatch cls-closed" aria-hidden="true" />
                    <span className="legend-label">{MAP_CLASS_LABELS.closed}</span>
                    <span className="legend-count">{fmt0(pressureCounts[6])}</span>
                  </li>
                )}
              </ul>
              <p className="legend-note">People within 60 miles per acre of walk-in public hunting land nearby, in fifths of all places. Select a place for reported visits and drawn hunters.</p>
            </>
          ) : (
            <ul className="legend-list" aria-label="Hunting access">
              {classes.map((c) => (
                <li key={c}>
                  <span className={`swatch cls-${c}`} aria-hidden="true" />
                  <span className="legend-label">{MAP_CLASS_LABELS[c]}</span>
                  <span className="legend-count">{fmt0(counts[c])}</span>
                </li>
              ))}
            </ul>
          )}
          {overlays.details && detailsVisible && (
            <div className="legend-group">
              <div className="legend-title">Inside TPWD units</div>
              <ul className="legend-list">
                <li>
                  <span className="swatch hatch-critical" aria-hidden="true" />
                  <span className="legend-label">{DETAIL_LABELS['no-hunt']} / sanctuary</span>
                </li>
                <li>
                  <span className="swatch private-fill" aria-hidden="true" />
                  <span className="legend-label">{DETAIL_LABELS.private}</span>
                </li>
                <li>
                  <span className="swatch outline-only" aria-hidden="true" />
                  <span className="legend-label">Compartment boundary</span>
                </li>
              </ul>
              <ul className="glyph-list">
                {Object.entries(FACILITY_GLYPHS).map(([k, g]) => (
                  <li key={k}>
                    <span className="glyph" aria-hidden="true">
                      {g}
                    </span>
                    {DETAIL_LABELS[k].replace(/ \/.*$/, '')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {overlays.zones && (
            <div className="legend-group">
              <ul className="legend-list">
                <li>
                  <span className="line-swatch" aria-hidden="true" />
                  <span className="legend-label">{zoneLabel(overlays.zones)} (TPWD)</span>
                </li>
              </ul>
            </div>
          )}
          {overlays.mvum && (
            <div className="legend-group">
              <div className="legend-title">Forest roads (MVUM)</div>
              <ul className="legend-list">
                <li>
                  <span className="line-swatch line-road" aria-hidden="true" />
                  <span className="legend-label">Open today, highway-legal vehicles</span>
                </li>
                <li>
                  <span className="line-swatch line-ohv" aria-hidden="true" />
                  <span className="legend-label">Open today, including OHVs</span>
                </li>
                <li>
                  <span className="line-swatch line-road line-dashed" aria-hidden="true" />
                  <span className="legend-label">Closed today (seasonal)</span>
                </li>
              </ul>
              <p className="legend-note">Other roads and trails on national forest land are closed to motor vehicles. Zoom in to see the routes.</p>
            </div>
          )}
          {(overlays.cwd || overlays.boatRamps) && (
            <div className="legend-group">
              <ul className="legend-list">
                {overlays.cwd && (
                  <li>
                    <span className="dot dot-critical" aria-hidden="true" />
                    <span className="legend-label">CWD detection (TPWD)</span>
                  </li>
                )}
                {overlays.boatRamps && (
                  <li>
                    <span className="dot dot-neutral" aria-hidden="true" />
                    <span className="legend-label">Boat ramp</span>
                  </li>
                )}
              </ul>
            </div>
          )}
          {overlays.drought && (
            <div className="legend-group">
              <div className="legend-title">U.S. Drought Monitor</div>
              <ul className="scale-legend">
                {DROUGHT_COLORS.map((c, i) => (
                  <li key={c}>
                    <span className="scale-swatch" style={{ background: c }} aria-hidden="true" />
                    {DROUGHT_LABELS[i]}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {overlays.details && !detailsVisible && <p className="legend-note">Zoom in on a TPWD unit to see no-hunt zones, parking and camps.</p>}
          {overlays.radar && <p className="legend-note">Radar: NEXRAD base reflectivity, updated every 5 minutes.</p>}
          {overlays.landcover && (
            <p className="legend-note">
              Land cover:{' '}
              <a href="https://www.mrlc.gov/data/legends/national-land-cover-database-class-legend-and-description" target="_blank" rel="noopener noreferrer">
                NLCD class legend
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
