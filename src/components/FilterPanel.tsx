import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ACCESS,
  ACRE_OPTIONS,
  activeFilterCount,
  AGENCIES,
  CATEGORIES,
  DEFAULT_FILTERS,
  facetCounts,
  RADIUS_OPTIONS,
  SPECIES,
  STATUSES,
  toggle,
  type FacetKey,
  type Filters,
  type IndexedLand,
  type Origin,
} from '../lib/filters.ts';
import { fmt0 } from '../lib/format.ts';
import { AGENCY_LABELS, METHOD_LABELS, METHODS, SPECIES_LABELS, STATUS_LABELS } from '../types.ts';

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  index: IndexedLand[];
  origin: Origin | null;
  onOrigin: (o: Origin | null) => void;
  counties: string[];
  ecoregions: string[];
}

const SHORT_CATEGORY: Record<string, string> = {
  wma: 'WMAs',
  phl: 'Public hunting lands',
  dove: 'Dove & small game leases',
  'state-park': 'State parks',
  corps: 'Army Corps lakes',
  forest: 'National forests & grasslands',
  refuge: 'Wildlife refuges',
  nps: 'National Park Service',
  blm: 'BLM',
  military: 'Military bases',
};

const SHORT_ACCESS: Record<string, string> = {
  license: 'License only',
  aph: 'APH permit',
  permit: 'Agency permit',
  draw: 'Drawn hunts',
  military: 'Military permit',
};

function Chips<T extends string>({
  label,
  options,
  selected,
  counts,
  names,
  onToggle,
}: {
  label: string;
  options: readonly T[];
  selected: T[];
  counts: Map<string, number>;
  names: Record<string, string>;
  onToggle: (v: T) => void;
}) {
  return (
    <fieldset className="chip-group">
      <legend>{label}</legend>
      <div className="chips">
        {options.map((o) => {
          const n = counts.get(o) ?? 0;
          const on = selected.includes(o);
          if (!n && !on) return null;
          return (
            <button key={o} type="button" className="chip" aria-pressed={on} onClick={() => onToggle(o)}>
              {names[o]}
              <span className="chip-count">{fmt0(n)}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

interface Place {
  name: string;
  detail: string;
  lngLat: [number, number];
}

/** Parse "30.27, -97.74" style input. */
function parseCoords(q: string): Place | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, detail: 'Coordinates', lngLat: [lon, lat] };
}

function LocationSearch({ origin, onOrigin }: { origin: Origin | null; onOrigin: (o: Origin | null) => void }) {
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const listId = useId();
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    const coords = parseCoords(q);
    if (coords) {
      setPlaces([coords]);
      return;
    }
    if (q.trim().length < 2) {
      setPlaces([]);
      return;
    }
    const ctrl = new AbortController();
    timer.current = window.setTimeout(async () => {
      try {
        const r = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.trim())}&count=10&language=en&countryCode=US&format=json`,
          { signal: ctrl.signal },
        );
        const data = (await r.json()) as { results?: { name: string; latitude: number; longitude: number; admin1?: string; admin2?: string }[] };
        const list = (data.results ?? [])
          .map((p) => ({
            name: p.name,
            detail: [p.admin2 && p.admin2 !== p.name ? `${p.admin2} County` : '', p.admin1].filter(Boolean).join(', '),
            lngLat: [p.longitude, p.latitude] as [number, number],
            texas: p.admin1 === 'Texas',
          }))
          .sort((a, b) => Number(b.texas) - Number(a.texas))
          .slice(0, 6);
        setPlaces(list);
        setActive(0);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setPlaces([]);
      }
    }, 250);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer.current);
    };
  }, [q]);

  const choose = (p: Place) => {
    onOrigin({ lngLat: p.lngLat, label: p.name, source: 'search' });
    setQ('');
    setPlaces([]);
    setOpen(false);
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setGeoError('This browser cannot share its location.');
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onOrigin({ lngLat: [pos.coords.longitude, pos.coords.latitude], label: 'your location', source: 'gps' });
      },
      (err) => {
        setLocating(false);
        setGeoError(err.code === err.PERMISSION_DENIED ? 'Location permission was denied.' : 'Could not get your location.');
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
    );
  };

  if (origin) {
    return (
      <div className="origin-chip">
        <span>
          Near <strong>{origin.label}</strong>
        </span>
        <button type="button" className="icon-button" onClick={() => onOrigin(null)} aria-label="Clear location">
          ×
        </button>
      </div>
    );
  }

  return (
    <div className="location-search">
      <div className="combo">
        <input
          type="search"
          placeholder="Town, city or lat, lon"
          aria-label="Find land near a place"
          role="combobox"
          aria-expanded={open && places.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && places[active] ? `${listId}-${active}` : undefined}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(places.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter' && places[active]) {
              e.preventDefault();
              choose(places[active]);
            } else if (e.key === 'Escape') setOpen(false);
          }}
        />
        {open && places.length > 0 && (
          <ul className="combo-list" id={listId} role="listbox">
            {places.map((p, i) => (
              <li
                key={`${p.name}-${p.lngLat.join()}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : ''}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(p);
                }}
              >
                <span>{p.name}</span>
                <span className="muted">{p.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" className="button" onClick={locate} disabled={locating}>
        {locating ? 'Locating…' : 'Use my location'}
      </button>
      {geoError && <p className="error-note">{geoError}</p>}
    </div>
  );
}

export function FilterPanel({ filters, onChange, index, origin, onOrigin, counties, ecoregions }: Props) {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const counts = useMemo(() => {
    const keys: FacetKey[] = ['categories', 'species', 'methods', 'access', 'statuses', 'agencies'];
    return Object.fromEntries(keys.map((k) => [k, facetCounts(index, filters, k, origin)])) as Record<FacetKey, Map<string, number>>;
  }, [index, filters, origin]);
  const active = activeFilterCount(filters);
  const moreActive = (filters.agencies.length ? 1 : 0) + (filters.county ? 1 : 0) + (filters.ecoregion ? 1 : 0) + (filters.minAcres ? 1 : 0);
  const [more, setMore] = useState(moreActive > 0);

  return (
    <div className="filters">
      <div className="search-row">
        <input
          type="search"
          className="search"
          placeholder="Search by name, county or unit number"
          aria-label="Search public hunting land"
          value={filters.q}
          onChange={(e) => set({ q: e.target.value })}
        />
      </div>

      <div className="near-row">
        <LocationSearch origin={origin} onOrigin={onOrigin} />
        {origin && (
          <label className="inline-select">
            Within
            <select value={filters.radius} onChange={(e) => set({ radius: Number(e.target.value) })}>
              {RADIUS_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r ? `${r} miles` : 'any distance'}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <Chips
        label="Land type"
        options={CATEGORIES}
        selected={filters.categories}
        counts={counts.categories}
        names={SHORT_CATEGORY}
        onToggle={(v) => set({ categories: toggle(filters.categories, v) })}
      />
      <Chips
        label="Game"
        options={SPECIES}
        selected={filters.species}
        counts={counts.species}
        names={SPECIES_LABELS}
        onToggle={(v) => set({ species: toggle(filters.species, v) })}
      />
      <Chips
        label="Method"
        options={METHODS}
        selected={filters.methods}
        counts={counts.methods}
        names={METHOD_LABELS}
        onToggle={(v) => set({ methods: toggle(filters.methods, v) })}
      />
      {filters.methods.length > 0 && (
        <p className="filter-hint">
          {filters.species.length ? 'Areas where the chosen game may be taken with the chosen method.' : 'Areas where some game may be taken with the chosen method.'}{' '}
          Where an area lists no rule, Texas law is assumed; check the area rules before you go.
        </p>
      )}
      <Chips
        label="Permit"
        options={ACCESS}
        selected={filters.access}
        counts={counts.access}
        names={SHORT_ACCESS}
        onToggle={(v) => set({ access: toggle(filters.access, v) })}
      />

      <div className="filter-footer">
        <button type="button" className="link-button" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? 'Fewer filters' : `More filters${moreActive ? ` (${moreActive})` : ''}`}
        </button>
        {active > 0 && (
          <button type="button" className="link-button" onClick={() => onChange({ ...DEFAULT_FILTERS })}>
            Reset all ({active})
          </button>
        )}
      </div>

      {more && (
        <div className="more-filters">
          <fieldset className="chip-group">
            <legend>Hunting status</legend>
            <div className="checks">
              {STATUSES.map((s) => (
                <label key={s} className="check">
                  <input type="checkbox" checked={filters.statuses.includes(s)} onChange={() => set({ statuses: toggle(filters.statuses, s) })} />
                  {STATUS_LABELS[s]}
                  <span className="chip-count">{fmt0(counts.statuses.get(s) ?? 0)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Chips
            label="Agency"
            options={AGENCIES}
            selected={filters.agencies}
            counts={counts.agencies}
            names={AGENCY_LABELS}
            onToggle={(v) => set({ agencies: toggle(filters.agencies, v) })}
          />
          <div className="select-row">
            <label>
              County
              <select value={filters.county} onChange={(e) => set({ county: e.target.value })}>
                <option value="">Any county</option>
                {counties.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ecoregion
              <select value={filters.ecoregion} onChange={(e) => set({ ecoregion: e.target.value })}>
                <option value="">Any ecoregion</option>
                {ecoregions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Size
              <select value={filters.minAcres} onChange={(e) => set({ minAcres: Number(e.target.value) })}>
                {ACRE_OPTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a ? `${fmt0(a)}+ acres` : 'Any size'}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
