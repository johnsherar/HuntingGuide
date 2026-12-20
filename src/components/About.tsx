import { useEffect, useRef } from 'react';
import type { DataMeta } from '../types.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  meta: DataMeta | null;
}

export function About({ open, onClose, meta }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="about"
      aria-labelledby="about-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="about-inner">
        <header className="about-head">
          <h2 id="about-title">About this map</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <p>
          Texas has little public land, and it is split among many programs. This map puts them in one place: TPWD Wildlife Management
          Areas and Annual Public Hunting units (including dove and small-game leases and the state parks with public hunts), U.S. Army
          Corps of Engineers lakes, national forests and grasslands, national wildlife refuges, National Park Service units, BLM land and
          the military bases that run public hunting programs.
        </p>
        <h3>Reading the map</h3>
        <ul>
          <li>
            <strong>Colors show how you get in</strong>: blue needs the TPWD Annual Public Hunting (APH) permit, green needs only a license
            or the managing agency’s permit, orange is drawn or restricted hunts only, gray is not verified, and hatched gray is closed to
            hunting.
          </li>
          <li>Zoom in on a TPWD unit to see no-hunt zones, private in-holdings, parking, campsites, roads and registration stations.</li>
          <li>Select a place for its rules, seasons and contacts, a 7-day forecast with hunt-window conditions, the last 30 days of weather, shooting hours, solunar times, water levels, drought, wildlife sightings and nearby CWD detections.</li>
          <li>
            The <strong>Method</strong> filter works with <strong>Game</strong>: choose deer and archery to see places where deer may be
            taken with a bow. Methods come from each area’s rules and drawn hunts; where an area lists no rule, Texas law is assumed and
            the place’s Weapons and methods table says so.
          </li>
          <li>
            <strong>Hunting pressure</strong> estimates how crowded a place gets: people living within 60 miles per acre of public hunting
            land nearby, hunting visits reported by federal agencies, and last season’s drawn hunters. Sort by “Least pressure” to find the
            quietest places, or choose Layers → Color places by → Hunting pressure to see it on the map.
          </li>
          <li>The address bar keeps your filters and the selected place, so you can bookmark or share a view.</li>
        </ul>
        <h3>Before you go</h3>
        <p>
          This is a planning tool, not a legal source. Boundaries are simplified, Corps outlines include water and closed areas, and rules
          change during the season. Always read the{' '}
          <a href="https://tpwd.texas.gov/regulations/outdoor-annual/hunting/" target="_blank" rel="noopener noreferrer">
            Texas Outdoor Annual
          </a>
          , the unit’s map booklet or the agency’s hunting page, and carry the permits each place requires. Respect private in-holdings and
          posted closures.
        </p>
        <h3>Data sources</h3>
        {meta ? (
          <>
            <ul className="source-list">
              {meta.sources.map((s) => (
                <li key={s.name}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.name}
                  </a>
                  <span className="muted"> · retrieved {s.retrieved}</span>
                  {s.notes && <span className="muted"> · {s.notes}</span>}
                </li>
              ))}
            </ul>
            <p className="muted">
              Built {meta.generated.slice(0, 10)} for the {meta.season} season. Live data in the panels comes from Open-Meteo, the National
              Weather Service, USGS Water Data, NOAA Tides &amp; Currents, the U.S. Drought Monitor, iNaturalist, eBird (with your own key) and the Iowa
              Environmental Mesonet radar. Base maps:
              OpenFreeMap (OpenStreetMap contributors) and USGS The National Map.
            </p>
          </>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </div>
    </dialog>
  );
}
