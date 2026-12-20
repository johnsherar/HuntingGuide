import { useEffect, useRef, useState } from 'react';
import { BASEMAPS, zoneLabel, type BasemapId, type OverlayState, type ZoneType } from '../lib/mapStyle.ts';

interface Props {
  basemap: BasemapId;
  onBasemap: (b: BasemapId) => void;
  overlays: OverlayState;
  onOverlays: (o: OverlayState) => void;
}

type BoolKey = Exclude<keyof OverlayState, 'zones' | 'pressure'>;

const TOGGLES: { key: BoolKey; label: string; note: string }[] = [
  { key: 'details', label: 'Unit details', note: 'No-hunt zones, private in-holdings, parking, roads and campsites inside TPWD units (zoom in)' },
  { key: 'radar', label: 'Weather radar', note: 'Live NEXRAD reflectivity' },
  { key: 'drought', label: 'Drought', note: 'This week’s U.S. Drought Monitor' },
  { key: 'mvum', label: 'Forest roads open to vehicles', note: 'Forest Service Motor Vehicle Use Maps: national forests and grasslands (zoom in)' },
  { key: 'cwd', label: 'CWD detections', note: 'Chronic wasting disease cases, all years' },
  { key: 'boatRamps', label: 'Boat ramps', note: 'Public boat ramps and launches' },
  { key: 'hydro', label: 'Streams and lakes', note: 'USGS hydrography' },
  { key: 'landcover', label: 'Land cover', note: 'Forest, grassland, cropland, wetland (NLCD 2021)' },
  { key: 'counties', label: 'Counties', note: 'County lines and names' },
  { key: 'ecoregions', label: 'Ecoregions', note: 'Gould ecoregions of Texas' },
];

const ZONES: ZoneType[] = ['dove', 'duck', 'goose', 'crane'];

export function LayerControl({ basemap, onBasemap, overlays, onOverlays }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const on = Object.entries(overlays).filter(([k, v]) => k !== 'details' && v).length;
  return (
    <div className="layer-control" ref={ref}>
      <button type="button" className="map-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path d="M10 2.5l7.5 4-7.5 4-7.5-4z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M2.5 10l7.5 4 7.5-4M2.5 13.5l7.5 4 7.5-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
        Layers{on ? ` (${on})` : ''}
      </button>
      {open && (
        <div className="layer-panel map-card" role="dialog" aria-label="Map layers">
          <fieldset>
            <legend>Base map</legend>
            <div className="basemap-options">
              {BASEMAPS.map((b) => (
                <label key={b.id} className="radio" title={b.note}>
                  <input type="radio" name="basemap" checked={basemap === b.id} onChange={() => onBasemap(b.id)} />
                  {b.label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Color places by</legend>
            <div className="basemap-options">
              <label className="radio" title="How you get in: APH permit, license or agency permit, drawn hunts">
                <input type="radio" name="colorby" checked={!overlays.pressure} onChange={() => onOverlays({ ...overlays, pressure: false })} />
                Access
              </label>
              <label className="radio" title="Local demand: people within 60 miles per acre of walk-in public hunting land nearby">
                <input type="radio" name="colorby" checked={overlays.pressure} onChange={() => onOverlays({ ...overlays, pressure: true })} />
                Hunting pressure
              </label>
            </div>
          </fieldset>
          <fieldset>
            <legend>Hunting zones</legend>
            <div className="basemap-options">
              <label className="radio">
                <input type="radio" name="zones" checked={!overlays.zones} onChange={() => onOverlays({ ...overlays, zones: '' })} />
                None
              </label>
              {ZONES.map((z) => (
                <label key={z} className="radio">
                  <input type="radio" name="zones" checked={overlays.zones === z} onChange={() => onOverlays({ ...overlays, zones: z })} />
                  {zoneLabel(z).replace(' zones', '').replace('Sandhill crane', 'Crane')}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Overlays</legend>
            {TOGGLES.map((t) => (
              <label key={t.key} className="check layer-check">
                <input type="checkbox" checked={overlays[t.key]} onChange={() => onOverlays({ ...overlays, [t.key]: !overlays[t.key] })} />
                <span>
                  {t.label}
                  <span className="layer-note">{t.note}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </div>
  );
}
