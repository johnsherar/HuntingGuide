import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { About } from './components/About.tsx';
import { FilterPanel } from './components/FilterPanel.tsx';
import { LandDetail, type DetailTab } from './components/LandDetail.tsx';
import { LayerControl } from './components/LayerControl.tsx';
import { Legend } from './components/Legend.tsx';
import { MapView, type BBox, type Padding } from './components/MapView.tsx';
import { ResultsList } from './components/ResultsList.tsx';
import { mapClass, MAP_CLASS_ORDER, type MapClass } from './lib/colors.ts';
import { loadLands, loadMeta } from './lib/data.ts';
import { applyFilters, buildHash, buildIndex, distanceTo, parseHash, type Filters, type Origin, type SortKey } from './lib/filters.ts';
import { distanceToGeometry, type LngLat } from './lib/geo.ts';
import { useMediaQuery, useTheme, type ThemePref } from './lib/hooks.ts';
import { DEFAULT_OVERLAYS, overlaysFromList, overlaysToList, type BasemapId, type OverlayState } from './lib/mapStyle.ts';
import type { DataMeta, LandFeature } from './types.ts';

type Sheet = 'peek' | 'half' | 'full';

const BASEMAP_IDS: BasemapId[] = ['map', 'streets', 'topo', 'satellite'];
const TABS: DetailTab[] = ['overview', 'drawn', 'weather', 'conditions'];

function unionBbox(lands: LandFeature[]): BBox | null {
  if (!lands.length) return null;
  const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const l of lands) {
    const [w, s, e, n] = l.properties.bbox;
    b[0] = Math.min(b[0], w);
    b[1] = Math.min(b[1], s);
    b[2] = Math.max(b[2], e);
    b[3] = Math.max(b[3], n);
  }
  return b;
}

const THEME_NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_LABEL: Record<ThemePref, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };

export function App() {
  const initial = useMemo(() => parseHash(window.location.hash), []);
  const [lands, setLands] = useState<LandFeature[] | null>(null);
  const [meta, setMeta] = useState<DataMeta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(initial.filters);
  const [sort, setSort] = useState<SortKey>(initial.sort);
  const [selectedId, setSelectedId] = useState<string | null>(initial.land);
  const [tab, setTab] = useState<DetailTab>(TABS.includes(initial.tab as DetailTab) ? (initial.tab as DetailTab) : 'overview');
  const [basemap, setBasemap] = useState<BasemapId>(BASEMAP_IDS.includes(initial.basemap as BasemapId) ? (initial.basemap as BasemapId) : 'map');
  const [overlays, setOverlays] = useState<OverlayState>(() => overlaysFromList(initial.layers));
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [fitRequest, setFitRequest] = useState<{ bbox: BBox; seq: number } | null>(null);
  const [sheet, setSheet] = useState<Sheet>('half');
  const [aboutOpen, setAboutOpen] = useState(false);
  const [zoom, setZoom] = useState(5);
  const { pref, theme, setPref } = useTheme();
  const mobile = useMediaQuery('(max-width: 859px)');
  const sidebarScroll = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);

  useEffect(() => {
    loadLands()
      .then((fc) => setLands(fc.features))
      .catch((e: Error) => setLoadError(e.message));
    loadMeta()
      .then(setMeta)
      .catch(() => undefined);
  }, []);

  const index = useMemo(() => (lands ? buildIndex(lands) : []), [lands]);
  const byId = useMemo(() => new Map((lands ?? []).map((f) => [f.properties.id, f])), [lands]);
  const results = useMemo(() => applyFilters(index, filters, origin, sort), [index, filters, origin, sort]);
  const selected = selectedId ? byId.get(selectedId) : undefined;

  const visibleIds = useMemo(() => {
    const ids = results.map((r) => r.land.properties.id);
    if (selectedId && !ids.includes(selectedId) && byId.has(selectedId)) ids.push(selectedId);
    return ids;
  }, [results, selectedId, byId]);

  const classCounts = useMemo(() => {
    const c = Object.fromEntries(MAP_CLASS_ORDER.map((k) => [k, 0])) as Record<MapClass, number>;
    for (const r of results) c[mapClass(r.land.properties)]++;
    return c;
  }, [results]);

  const pressureCounts = useMemo(() => {
    const c = [0, 0, 0, 0, 0, 0, 0];
    for (const r of results) {
      const p = r.land.properties;
      c[p.status === 'closed' ? 6 : (p.pressureLevel ?? 0)]++;
    }
    return c;
  }, [results]);

  const counties = useMemo(() => [...new Set((lands ?? []).flatMap((l) => l.properties.counties))].sort(), [lands]);
  const ecoregions = useMemo(() => [...new Set((lands ?? []).flatMap((l) => l.properties.ecoregions ?? []))].sort(), [lands]);

  const nearby = useMemo(() => {
    if (!selected || !lands) return [];
    const c = selected.properties.center;
    return lands
      .filter((l) => l !== selected && l.properties.status !== 'closed')
      .map((l) => ({ land: l, distance: distanceToGeometry(c, l.geometry, l.properties.bbox) }))
      .filter((n) => n.distance <= 30)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 6);
  }, [selected, lands]);

  // Keep the URL in step with the view.
  useEffect(() => {
    const list = overlaysToList(overlays);
    const isDefault = list.join(',') === overlaysToList(DEFAULT_OVERLAYS).join(',');
    const layers = isDefault ? null : list.length ? list : ['none'];
    const hash = buildHash({ filters, sort, land: selectedId, tab, basemap, layers });
    if (hash !== window.location.hash) {
      window.history.replaceState(null, '', hash || window.location.pathname + window.location.search);
    }
    document.title = selected ? `${selected.properties.name} · Texas Public Hunting Map` : 'Texas Public Hunting Map';
  }, [filters, sort, selectedId, tab, basemap, overlays, selected]);

  const fitTo = useCallback((bbox: BBox | null) => {
    if (bbox) setFitRequest((r) => ({ bbox, seq: (r?.seq ?? 0) + 1 }));
  }, []);

  // Zoom to the land named in the URL once data arrives.
  const didInitialFit = useRef(false);
  useEffect(() => {
    if (didInitialFit.current || !lands) return;
    didInitialFit.current = true;
    if (initial.land) {
      const land = lands.find((l) => l.properties.id === initial.land);
      if (land) fitTo(land.properties.bbox);
      else setSelectedId(null);
    }
  }, [lands, initial.land, fitTo]);

  // Opening a shared link in a tab that already shows the map changes only the hash
  // (replaceState above never fires this event), so apply the new state.
  useEffect(() => {
    const onHashChange = () => {
      const s = parseHash(window.location.hash);
      const land = s.land ? byId.get(s.land) : undefined;
      setFilters(s.filters);
      setSort(s.sort);
      setTab(TABS.includes(s.tab as DetailTab) ? (s.tab as DetailTab) : 'overview');
      setBasemap(BASEMAP_IDS.includes(s.basemap as BasemapId) ? (s.basemap as BasemapId) : 'map');
      setOverlays(overlaysFromList(s.layers));
      setSelectedId(land ? land.properties.id : null);
      if (land) {
        fitTo(land.properties.bbox);
        sidebarScroll.current?.scrollTo({ top: 0 });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [byId, fitTo]);

  const select = useCallback(
    (id: string, fit: boolean) => {
      if (!selectedId && sidebarScroll.current) listScrollTop.current = sidebarScroll.current.scrollTop;
      setSelectedId(id);
      const land = byId.get(id);
      if (fit && land) fitTo(land.properties.bbox);
      if (mobile) setSheet((s) => (s === 'peek' ? 'half' : s));
      sidebarScroll.current?.scrollTo({ top: 0 });
    },
    [byId, fitTo, mobile, selectedId],
  );

  const changeOrigin = useCallback(
    (o: Origin | null) => {
      setOrigin(o);
      if (o) {
        setSort('default');
        const d = 0.6;
        fitTo([o.lngLat[0] - d, o.lngLat[1] - d * 0.8, o.lngLat[0] + d, o.lngLat[1] + d * 0.8]);
      } else {
        setFilters((f) => ({ ...f, radius: 0 }));
      }
    },
    [fitTo],
  );

  const onGeolocate = useCallback((pt: LngLat) => setOrigin({ lngLat: pt, label: 'your location', source: 'gps' }), []);

  const sheetPx = mobile ? (sheet === 'peek' ? 132 : sheet === 'half' ? Math.round(window.innerHeight * 0.5) : window.innerHeight - 64) : 0;
  const padding: Padding = mobile ? { top: 60, right: 30, bottom: sheetPx + 20, left: 30 } : { top: 50, right: 60, bottom: 50, left: 50 };

  const closeDetail = () => {
    const from = selectedId;
    setSelectedId(null);
    setTab('overview');
    // Return to where the list was, with focus back on the row that was opened.
    requestAnimationFrame(() => {
      const scroller = sidebarScroll.current;
      if (!scroller) return;
      scroller.scrollTo({ top: listScrollTop.current });
      const row = from ? scroller.querySelector<HTMLElement>(`.result[data-id="${CSS.escape(from)}"]`) : null;
      if (row) {
        row.focus({ preventScroll: true });
        const r = row.getBoundingClientRect();
        const box = scroller.getBoundingClientRect();
        if (r.top < box.top || r.bottom > box.bottom) row.scrollIntoView({ block: 'center' });
      }
    });
  };

  return (
    <div className={`app${mobile ? ` is-mobile sheet-${sheet}` : ''}`}>
      <aside className="sidebar" aria-label="Find public hunting land" style={mobile ? { height: sheetPx } : undefined}>
        {mobile && (
          <button
            type="button"
            className="sheet-handle"
            aria-label={sheet === 'full' ? 'Shrink panel' : 'Expand panel'}
            onClick={() => setSheet(sheet === 'peek' ? 'half' : sheet === 'half' ? 'full' : 'peek')}
          >
            <span aria-hidden="true" />
          </button>
        )}
        <header className="app-header">
          <div>
            <h1>Texas Public Hunting Map</h1>
            <p className="app-sub">WMAs, public hunting units, Corps lakes, national forests, refuges and more</p>
          </div>
          <div className="header-actions">
            <button type="button" className="icon-button" onClick={() => setPref(THEME_NEXT[pref])} title="Color theme" aria-label={`Theme: ${THEME_LABEL[pref]}`}>
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
              </svg>
              <span className="icon-button-label">{THEME_LABEL[pref]}</span>
            </button>
            <button type="button" className="icon-button" onClick={() => setAboutOpen(true)} aria-label="About this map and its data">
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path d="M10 9v5M10 6.2v.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </header>
        <div className="sidebar-scroll" ref={sidebarScroll}>
          {loadError ? (
            <p className="error-note" role="alert">
              The map data didn’t load ({loadError}). Reload the page to try again.
            </p>
          ) : !lands ? (
            <p className="loading" role="status">
              <span className="spinner" aria-hidden="true" /> Loading public land…
            </p>
          ) : selected ? (
            <LandDetail
              land={selected}
              tab={tab}
              onTab={setTab}
              onClose={closeDetail}
              onSelect={(id) => select(id, true)}
              onZoom={() => fitTo(selected.properties.bbox)}
              nearby={nearby}
              distance={origin ? distanceTo(origin, selected) : null}
              originLabel={origin?.label ?? null}
            />
          ) : (
            <>
              <FilterPanel
                filters={filters}
                onChange={setFilters}
                index={index}
                origin={origin}
                onOrigin={changeOrigin}
                counties={counties}
                ecoregions={ecoregions}
              />
              <ResultsList
                results={results}
                total={lands.length}
                selectedId={selectedId}
                sort={sort}
                hasOrigin={!!origin}
                byPressure={overlays.pressure}
                onSort={setSort}
                onSelect={(id) => select(id, true)}
                onHover={setHoverId}
                onZoomAll={() => fitTo(unionBbox(results.map((r) => r.land)))}
              />
            </>
          )}
        </div>
      </aside>
      <main className="map-area">
        {lands && (
          <MapView
            lands={lands}
            byId={byId}
            visibleIds={visibleIds.length === lands.length ? null : visibleIds}
            selectedId={selectedId}
            hoverId={hoverId}
            theme={theme}
            basemap={basemap}
            overlays={overlays}
            origin={origin?.lngLat ?? null}
            fitRequest={fitRequest}
            padding={padding}
            onSelect={(id) => select(id, false)}
            onGeolocate={onGeolocate}
            onZoom={setZoom}
          />
        )}
        <LayerControl basemap={basemap} onBasemap={setBasemap} overlays={overlays} onOverlays={setOverlays} />
        {lands && <Legend overlays={overlays} counts={classCounts} pressureCounts={pressureCounts} collapsedByDefault={mobile} detailsVisible={zoom >= 11} />}
      </main>
      <About open={aboutOpen} onClose={() => setAboutOpen(false)} meta={meta} />
    </div>
  );
}
