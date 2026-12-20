import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GeolocateControl,
  Map as MLMap,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type MapGeoJSONFeature,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { MAP_CLASS_SHORT, mapClass, type Theme } from '../lib/colors.ts';
import type { LngLat } from '../lib/geo.ts';
import {
  CLICK_LAYERS,
  composeStyle,
  DETAIL_LABELS,
  fetchBaseStyle,
  makeHatch,
  TEXAS_BOUNDS,
  type BasemapId,
  type OverlayState,
} from '../lib/mapStyle.ts';
import { isOpenOn, mmddInTexas, openText, VEHICLE_TEXT } from '../lib/mvum.ts';
import { demandLabel } from '../lib/pressure.ts';
import type { LandFeature, MvumProps } from '../types.ts';
import { CATEGORY_SINGULAR } from '../types.ts';

setWorkerUrl(workerUrl);

export type BBox = [number, number, number, number];

export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Props {
  lands: LandFeature[];
  byId: Map<string, LandFeature>;
  visibleIds: string[] | null;
  selectedId: string | null;
  hoverId: string | null;
  theme: Theme;
  basemap: BasemapId;
  overlays: OverlayState;
  origin: LngLat | null;
  fitRequest: { bbox: BBox; seq: number } | null;
  padding: Padding;
  onSelect: (id: string) => void;
  onGeolocate: (pt: LngLat) => void;
  onZoom: (zoom: number) => void;
}

const EMPTY_STYLE: StyleSpecification = { version: 8, sources: {}, layers: [] };

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Popup text for a Forest Service road or trail. */
export function describeRoute(p: MvumProps, today = mmddInTexas()): { title: string; lines: string[] } {
  const title = `${p.kind === 'trail' ? 'Trail' : 'Forest road'} ${p.num}${p.name ? ` · ${p.name}` : ''}`;
  const when = openText(p);
  const status = isOpenOn(p, today) ? 'Open today' : 'Closed today';
  const road = [p.surface ? `${p.surface[0].toUpperCase()}${p.surface.slice(1)}` : '', p.highClearance ? 'high-clearance vehicles' : ''].filter(Boolean).join(', ');
  return {
    title,
    lines: [
      `${status} · ${when === 'All year' ? 'open all year' : `open ${when}`}`,
      VEHICLE_TEXT[p.vehicles],
      road,
      p.district ? `${p.district}${/grassland/i.test(p.district) ? '' : ' Ranger District'}` : '',
    ],
  };
}

function popupContent(title: string, lines: string[], action?: { label: string; run: () => void }): HTMLElement {
  const root = el('div', 'map-popup');
  root.append(el('div', 'map-popup-title', title));
  for (const line of lines) if (line) root.append(el('div', 'map-popup-line', line));
  if (action) {
    const btn = el('button', 'map-popup-action', action.label) as HTMLButtonElement;
    btn.type = 'button';
    btn.addEventListener('click', action.run);
    root.append(btn);
  }
  return root;
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Padding that never swallows the whole canvas (fitBounds refuses to move if it would). */
function safePadding(padding: Padding, el: HTMLElement): Padding {
  const pad = { ...padding };
  const h = el.clientHeight || window.innerHeight;
  const w = el.clientWidth || window.innerWidth;
  if (pad.top + pad.bottom > h - 60) pad.top = pad.bottom = Math.max(10, (h - 60) / 2);
  if (pad.left + pad.right > w - 60) pad.left = pad.right = Math.max(10, (w - 60) / 2);
  return pad;
}

export function MapView(props: Props) {
  const { lands, theme, basemap, overlays, visibleIds, selectedId, hoverId, origin, fitRequest } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [ready, setReady] = useState(false);
  const [base, setBase] = useState<StyleSpecification | null>(null);
  const [detailsActive, setDetailsActive] = useState(false);

  // Label points (one per land) as a blob URL, so the style stays small and cheap to diff.
  // The lands never change after loading, so the URL is never revoked.
  const centersUrl = useMemo(() => {
    const fc = {
      type: 'FeatureCollection',
      features: lands.map((f) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: f.properties.center },
        properties: {
          id: f.properties.id,
          name: f.properties.name,
          status: f.properties.status,
          access: f.properties.access,
          acres: f.properties.acres ?? 0,
          pt: f.geometry.type === 'Point',
          pressureLevel: f.properties.pressureLevel ?? 0,
        },
      })),
    };
    return URL.createObjectURL(new Blob([JSON.stringify(fc)], { type: 'application/json' }));
  }, [lands]);

  useEffect(() => {
    let live = true;
    fetchBaseStyle(basemap, theme).then((s) => live && setBase(s));
    return () => {
      live = false;
    };
  }, [basemap, theme]);

  // Create the map once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const map = new MLMap({
      container,
      style: EMPTY_STYLE,
      bounds: TEXAS_BOUNDS,
      fitBoundsOptions: { padding: safePadding(propsRef.current.padding, container) },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
      minZoom: 3.5,
      maxZoom: 18,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    const geolocate = new GeolocateControl({
      positionOptions: { enableHighAccuracy: false, timeout: 15000 },
      trackUserLocation: false,
      showUserLocation: false,
      fitBoundsOptions: { maxZoom: 10 },
    });
    geolocate.on('geolocate', (pos) => propsRef.current.onGeolocate([pos.coords.longitude, pos.coords.latitude]));
    map.addControl(geolocate, 'top-right');
    map.addControl(new ScaleControl({ unit: 'imperial', maxWidth: 110 }), 'bottom-right');
    map.setMissingStyleImageResolver((id) => {
      const img = makeHatch(id);
      if (img && !map.hasImage(id)) map.addImage(id, img, { pixelRatio: 2 });
    });

    const tip = new Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'map-tip', maxWidth: '260px' });
    const popup = new Popup({ closeButton: true, closeOnClick: true, offset: 10, className: 'map-click-popup', maxWidth: '280px' });
    const layersPresent = (ids: string[]) => ids.filter((id) => map.getLayer(id));
    const boxAround = (e: MapMouseEvent, r: number): [[number, number], [number, number]] => [
      [e.point.x - r, e.point.y - r],
      [e.point.x + r, e.point.y + r],
    ];

    const landFrom = (feats: MapGeoJSONFeature[]): LandFeature | undefined => {
      const { byId } = propsRef.current;
      let best: LandFeature | undefined;
      for (const f of feats) {
        const land = byId.get(String(f.properties.id));
        if (!land) continue;
        if (!best || (land.properties.acres ?? 0) < (best.properties.acres ?? 0)) best = land;
      }
      return best;
    };

    const describePoint = (f: MapGeoJSONFeature): { title: string; lines: string[] } => {
      const p = f.properties as Record<string, string | number | undefined>;
      if (f.layer.id === 'app-ramps') return { title: 'Boat ramp', lines: [String(p.name ?? ''), String(p.water ?? '')] };
      if (f.layer.id === 'app-mvum-open' || f.layer.id === 'app-mvum-closed') return describeRoute(f.properties as unknown as MvumProps);
      if (f.layer.id === 'app-cwd') {
        return {
          title: 'CWD detection',
          lines: [`${p.species} · ${p.season}`, `${p.county} County · ${p.source}`, p.zone ? String(p.zone) : ''],
        };
      }
      const land = p.landId ? propsRef.current.byId.get(String(p.landId)) : undefined;
      const kind = String(p.kind ?? '');
      return {
        title: DETAIL_LABELS[kind] ?? String(p.label ?? 'Feature'),
        lines: [p.label && p.label !== DETAIL_LABELS[kind] ? String(p.label) : '', land ? land.properties.name : ''],
      };
    };

    map.on('click', (e) => {
      tip.remove();
      const points = map.queryRenderedFeatures(boxAround(e, 6), { layers: layersPresent(CLICK_LAYERS.points) });
      if (points.length) {
        const { title, lines } = describePoint(points[0]);
        popup.setLngLat(e.lngLat).setDOMContent(popupContent(title, lines)).addTo(map);
        return;
      }
      const landFeats = map.queryRenderedFeatures(boxAround(e, 4), { layers: layersPresent(CLICK_LAYERS.lands) });
      const land = landFrom(landFeats);
      const areas = map.queryRenderedFeatures(e.point, { layers: layersPresent(CLICK_LAYERS.areas) });
      if (areas.length) {
        const kind = String(areas[0].properties.kind);
        const lines = [String(areas[0].properties.label ?? ''), land ? land.properties.name : ''];
        popup.setLngLat(e.lngLat).setDOMContent(popupContent(DETAIL_LABELS[kind] ?? kind, lines)).addTo(map);
      }
      if (land) propsRef.current.onSelect(land.properties.id);
    });

    let frame = 0;
    map.on('mousemove', (e) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const points = map.queryRenderedFeatures(boxAround(e, 5), { layers: layersPresent(CLICK_LAYERS.points) });
        const landFeats = points.length ? [] : map.queryRenderedFeatures(boxAround(e, 3), { layers: layersPresent(CLICK_LAYERS.lands) });
        const land = landFrom(landFeats);
        map.getCanvas().style.cursor = points.length || land ? 'pointer' : '';
        // While a click popup is open, a hover tip would sit on top of it.
        if (popup.isOpen()) {
          tip.remove();
        } else if (points.length) {
          const { title, lines } = describePoint(points[0]);
          tip.setLngLat(e.lngLat).setDOMContent(popupContent(title, lines.slice(0, 1))).addTo(map);
        } else if (land) {
          const p = land.properties;
          const level = propsRef.current.overlays.pressure ? (demandLabel(p) ?? 'No pressure estimate') : null;
          const line = `${CATEGORY_SINGULAR[p.category]} · ${level ?? MAP_CLASS_SHORT[mapClass(p)]}`;
          tip.setLngLat(e.lngLat).setDOMContent(popupContent(p.name, [line])).addTo(map);
        } else {
          tip.remove();
        }
      });
    });
    map.getCanvas().addEventListener('mouseleave', () => tip.remove());
    map.on('zoomend', () => {
      const z = map.getZoom();
      if (z >= 9.5) setDetailsActive(true);
      propsRef.current.onZoom(z);
    });
    map.on('load', () => setReady(true));
    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map;
    return () => {
      if (frame) cancelAnimationFrame(frame);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const style = useMemo(
    () =>
      base
        ? composeStyle(base, { theme, overlays, visibleIds, selectedId, hoverId, centersUrl, detailsActive, origin })
        : null,
    [base, theme, overlays, visibleIds, selectedId, hoverId, centersUrl, detailsActive, origin],
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !style) return;
    map.setStyle(style, { diff: true });
  }, [style, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitRequest) return;
    const [w, s, e, n] = fitRequest.bbox;
    const pad = safePadding(propsRef.current.padding, map.getContainer());
    map.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: pad, maxZoom: w === e ? 12 : 13.5, duration: prefersReducedMotion() ? 0 : 900 },
    );
  }, [fitRequest]);

  return <div ref={containerRef} className="map" role="region" aria-label="Map of Texas public hunting land" />;
}
