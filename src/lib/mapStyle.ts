/**
 * The map is declarative: `composeStyle` builds the whole MapLibre style from
 * the basemap plus the app's sources and layers for the current state, and the
 * map applies it with `setStyle(style, { diff: true })`, so MapLibre only
 * changes what differs. GeoJSON sources are referenced by URL to keep diffs cheap.
 */
import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import { DROUGHT_COLORS, PALETTE, PRESSURE_RAMP, type Theme } from './colors.ts';
import { dataUrl } from './data.ts';
import type { LngLat } from './geo.ts';
import { DROUGHT_TEXAS_URL } from './live.ts';
import { mmddInTexas, openOnExpr } from './mvum.ts';

export type BasemapId = 'map' | 'streets' | 'topo' | 'satellite';

export const BASEMAPS: { id: BasemapId; label: string; note: string }[] = [
  { id: 'map', label: 'Map', note: 'Plain base that keeps the land colors easy to read' },
  { id: 'topo', label: 'Topo', note: 'USGS topographic map: contours, creeks, roads' },
  { id: 'satellite', label: 'Satellite', note: 'USGS aerial imagery with labels' },
  { id: 'streets', label: 'Streets', note: 'OpenStreetMap roads and places' },
];

export type ZoneType = 'dove' | 'duck' | 'goose' | 'crane';

export interface OverlayState {
  details: boolean;
  zones: ZoneType | '';
  counties: boolean;
  ecoregions: boolean;
  boatRamps: boolean;
  cwd: boolean;
  mvum: boolean;
  radar: boolean;
  drought: boolean;
  landcover: boolean;
  hydro: boolean;
  /** Color places by hunting pressure instead of by access. */
  pressure: boolean;
}

export const DEFAULT_OVERLAYS: OverlayState = {
  details: true,
  zones: '',
  counties: false,
  ecoregions: false,
  boatRamps: false,
  cwd: false,
  mvum: false,
  radar: false,
  drought: false,
  landcover: false,
  hydro: false,
  pressure: false,
};

type BoolOverlay = Exclude<keyof OverlayState, 'zones'>;
const BOOL_KEYS: BoolOverlay[] = ['details', 'counties', 'ecoregions', 'boatRamps', 'cwd', 'mvum', 'radar', 'drought', 'landcover', 'hydro', 'pressure'];

export function overlaysToList(o: OverlayState): string[] {
  const list: string[] = BOOL_KEYS.filter((k) => o[k]);
  if (o.zones) list.push(`zones:${o.zones}`);
  return list;
}

export function overlaysFromList(list: string[] | null): OverlayState {
  if (!list) return { ...DEFAULT_OVERLAYS };
  const o: OverlayState = { ...DEFAULT_OVERLAYS, details: false };
  for (const item of list) {
    if ((BOOL_KEYS as string[]).includes(item)) o[item as BoolOverlay] = true;
    const z = /^zones:(dove|duck|goose|crane)$/.exec(item);
    if (z) o.zones = z[1] as ZoneType;
  }
  return o;
}

export const DETAIL_LABELS: Record<string, string> = {
  compartment: 'Hunting compartment',
  'no-hunt': 'No hunting',
  private: 'Private land, no access',
  sanctuary: 'Waterfowl sanctuary',
  wetland: 'Wetland / marsh hunt area',
  'dove-field': 'Dove field',
  'walk-in': 'Walk-in hunting',
  archery: 'Archery only',
  youth: 'Youth / adult only',
  park: 'State park',
  other: 'Special use area',
  info: 'Info / registration station',
  parking: 'Parking',
  access: 'Access point / gate',
  camp: 'Campsite',
  boat: 'Boat ramp / launch',
  hq: 'Headquarters / check station',
  blind: 'Viewing blind',
  water: 'Water trough / windmill',
  road: 'Road',
  trail: 'Trail',
  fence: 'Fence',
  levee: 'Levee / canal',
};

/** One-letter glyphs drawn inside facility markers (also shown in the legend). */
export const FACILITY_GLYPHS: Record<string, string> = {
  info: 'i',
  parking: 'P',
  access: 'A',
  camp: 'C',
  boat: 'B',
  hq: 'H',
  blind: 'V',
  water: 'W',
};

export const TEXAS_BOUNDS: [[number, number], [number, number]] = [
  [-106.65, 25.84],
  [-93.51, 36.5],
];

const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];
const USGS_ATTR = '<a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>';

function rasterStyle(service: string, background: string): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      basemap: {
        type: 'raster',
        tiles: [`https://basemap.nationalmap.gov/arcgis/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`],
        tileSize: 256,
        maxzoom: 16,
        attribution: USGS_ATTR,
      },
    },
    layers: [
      { id: 'basemap-background', type: 'background', paint: { 'background-color': background } },
      { id: 'basemap', type: 'raster', source: 'basemap' },
    ],
  };
}

const styleCache = new Map<string, Promise<StyleSpecification>>();

function fetchOpenFreeMap(name: string): Promise<StyleSpecification> {
  let p = styleCache.get(name);
  if (!p) {
    p = fetch(`https://tiles.openfreemap.org/styles/${name}`).then((r) => {
      if (!r.ok) throw new Error(`Basemap style ${name}: HTTP ${r.status}`);
      return r.json() as Promise<StyleSpecification>;
    });
    styleCache.set(name, p);
    p.catch(() => styleCache.delete(name));
  }
  return p;
}

/** The basemap style for a basemap choice and theme. Falls back to USGS Topo if OpenFreeMap is unreachable. */
export async function fetchBaseStyle(id: BasemapId, theme: Theme): Promise<StyleSpecification> {
  if (id === 'topo') return rasterStyle('USGSTopo', '#f4f1ea');
  if (id === 'satellite') return rasterStyle('USGSImageryTopo', '#1b2a1b');
  const name = id === 'streets' ? 'liberty' : theme === 'dark' ? 'dark' : 'positron';
  try {
    return await fetchOpenFreeMap(name);
  } catch (e) {
    console.warn('Falling back to the USGS basemap:', e);
    return rasterStyle('USGSTopo', '#f4f1ea');
  }
}

export interface StyleContext {
  theme: Theme;
  overlays: OverlayState;
  /** Ids of lands that pass the filters, or null for all. */
  visibleIds: string[] | null;
  selectedId: string | null;
  hoverId: string | null;
  /** Blob URL of the land label points. */
  centersUrl: string;
  /** True once the map has been zoomed in far enough to want unit details. */
  detailsActive: boolean;
  origin: LngLat | null;
  /** Today as month*100+day, for seasonal forest roads (defaults to today in Texas). */
  today?: number;
}

/** Map class from status and access, as a MapLibre expression (mirrors colors.ts `mapClass`). */
const CLASS_EXPR: ExpressionSpecification = [
  'case',
  ['==', ['get', 'status'], 'closed'],
  'closed',
  ['==', ['get', 'status'], 'unknown'],
  'unknown',
  ['==', ['get', 'status'], 'limited'],
  'limited',
  ['in', 'aph', ['get', 'access']],
  'aph',
  'open',
];

function classColor(theme: Theme): DataDrivenPropertyValueSpecification<string> {
  const p = PALETTE[theme];
  return ['match', CLASS_EXPR, 'aph', p.aph, 'open', p.open, 'limited', p.limited, 'unknown', p.unknown, p.closed];
}

/** Fill by local-demand level; places without an estimate are gray, closed ones keep their hatch. */
function pressureColor(theme: Theme): DataDrivenPropertyValueSpecification<string> {
  const r = PRESSURE_RAMP[theme];
  const p = PALETTE[theme];
  return [
    'case',
    ['==', ['get', 'status'], 'closed'],
    p.closed,
    ['match', ['coalesce', ['get', 'pressureLevel'], 0], 1, r[0], 2, r[1], 3, r[2], 4, r[3], 5, r[4], p.unknown],
  ];
}

const isPoint: FilterSpecification = ['==', ['geometry-type'], 'Point'];
const notPoint: FilterSpecification = ['!=', ['geometry-type'], 'Point'];

function all(...filters: (FilterSpecification | null)[]): FilterSpecification {
  const list = filters.filter((f): f is FilterSpecification => f != null);
  if (!list.length) return ['all'] as FilterSpecification;
  return list.length === 1 ? list[0] : (['all', ...list] as FilterSpecification);
}

const kindIn = (...kinds: string[]): FilterSpecification => ['in', ['get', 'kind'], ['literal', kinds]];

export function hatchImageId(kind: 'closed' | 'critical', theme: Theme): string {
  return `hatch-${kind}-${theme}`;
}

/** 45° hatch pattern for closed lands and no-hunt zones (drawn at 2x). */
export function makeHatch(id: string): { width: number; height: number; data: Uint8ClampedArray } | null {
  const m = /^hatch-(closed|critical)-(light|dark)$/.exec(id);
  if (!m) return null;
  const p = PALETTE[m[2] as Theme];
  const color = m[1] === 'critical' ? p.critical : p.closed;
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.strokeStyle = color;
  ctx.globalAlpha = m[1] === 'critical' ? 0.75 : 0.6;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'square';
  ctx.beginPath();
  for (let o = -size; o <= size; o += 8) {
    ctx.moveTo(o, size);
    ctx.lineTo(o + size, 0);
  }
  ctx.stroke();
  const img = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: img.data };
}

const ZONE_LABELS: Record<ZoneType, string> = { dove: 'Dove zones', duck: 'Duck zones', goose: 'Goose zones', crane: 'Sandhill crane zones' };
export const zoneLabel = (z: ZoneType) => ZONE_LABELS[z];

/** App sources and layers for the current state, split into those drawn under and over basemap labels. */
function appLayers(ctx: StyleContext): { sources: Record<string, SourceSpecification>; under: LayerSpecification[]; over: LayerSpecification[] } {
  const p = PALETTE[ctx.theme];
  const o = ctx.overlays;
  const color = o.pressure ? pressureColor(ctx.theme) : classColor(ctx.theme);
  const visible: FilterSpecification | null = ctx.visibleIds ? ['in', ['get', 'id'], ['literal', ctx.visibleIds]] : null;
  const sources: Record<string, SourceSpecification> = {
    'app-lands': {
      type: 'geojson',
      data: dataUrl('lands.geojson'),
      attribution: 'Boundaries: TPWD, USGS PAD-US, USFWS, USACE',
    },
    'app-centers': { type: 'geojson', data: ctx.centersUrl },
  };
  const under: LayerSpecification[] = [];
  const over: LayerSpecification[] = [];

  // --- raster and polygon overlays under the lands
  if (o.landcover) {
    sources['app-landcover'] = {
      type: 'raster',
      tiles: [
        'https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms?service=WMS&request=GetMap&layers=NLCD_2021_Land_Cover_L48' +
          '&styles=&format=image/png&transparent=true&version=1.1.1&width=256&height=256&srs=EPSG:3857&bbox={bbox-epsg-3857}',
      ],
      tileSize: 256,
      attribution: 'Land cover: <a href="https://www.mrlc.gov/" target="_blank" rel="noopener">NLCD 2021 (MRLC)</a>',
    };
    under.push({ id: 'app-landcover', type: 'raster', source: 'app-landcover', paint: { 'raster-opacity': 0.6 } });
  }
  if (o.hydro) {
    sources['app-hydro'] = {
      type: 'raster',
      tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSHydroCached/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 16,
      attribution: USGS_ATTR,
    };
    under.push({ id: 'app-hydro', type: 'raster', source: 'app-hydro', paint: { 'raster-opacity': 0.9 } });
  }
  if (o.drought) {
    sources['app-drought'] = {
      type: 'geojson',
      data: DROUGHT_TEXAS_URL,
      attribution: '<a href="https://droughtmonitor.unl.edu/" target="_blank" rel="noopener">U.S. Drought Monitor</a>',
    };
    under.push({
      id: 'app-drought',
      type: 'fill',
      source: 'app-drought',
      paint: {
        'fill-color': ['match', ['get', 'dm'], 0, DROUGHT_COLORS[0], 1, DROUGHT_COLORS[1], 2, DROUGHT_COLORS[2], 3, DROUGHT_COLORS[3], DROUGHT_COLORS[4]],
        'fill-opacity': 0.42,
      },
    });
  }

  // --- lands
  under.push(
    {
      id: 'app-lands-fill',
      type: 'fill',
      source: 'app-lands',
      filter: all(notPoint, ['!=', ['get', 'status'], 'closed'], visible),
      paint: {
        'fill-color': color,
        // The pressure ramp needs a stronger fill so its five steps stay apart.
        'fill-opacity': o.pressure
          ? ['interpolate', ['linear'], ['zoom'], 5, 0.75, 13, 0.4]
          : ['interpolate', ['linear'], ['zoom'], 5, ctx.theme === 'dark' ? 0.42 : 0.34, 13, ctx.theme === 'dark' ? 0.22 : 0.16],
      },
    },
    {
      id: 'app-lands-closed',
      type: 'fill',
      source: 'app-lands',
      filter: all(notPoint, ['==', ['get', 'status'], 'closed'], visible),
      paint: { 'fill-pattern': hatchImageId('closed', ctx.theme) },
    },
  );

  // --- unit details (TPWD), only once zoomed in
  if (o.details && ctx.detailsActive) {
    sources['app-details'] = { type: 'geojson', data: dataUrl('details.geojson'), attribution: 'Unit details: TPWD' };
    const DETAIL_MIN = 11;
    under.push(
      {
        id: 'app-detail-private',
        type: 'fill',
        source: 'app-details',
        minzoom: DETAIL_MIN,
        filter: kindIn('private'),
        paint: { 'fill-color': p.privateFill, 'fill-opacity': 0.38 },
      },
      {
        id: 'app-detail-nohunt',
        type: 'fill',
        source: 'app-details',
        minzoom: DETAIL_MIN,
        filter: kindIn('no-hunt', 'sanctuary'),
        paint: { 'fill-pattern': hatchImageId('critical', ctx.theme) },
      },
      {
        id: 'app-detail-nohunt-line',
        type: 'line',
        source: 'app-details',
        minzoom: DETAIL_MIN,
        filter: kindIn('no-hunt', 'sanctuary'),
        paint: { 'line-color': p.critical, 'line-width': 1.5 },
      },
      {
        id: 'app-detail-compartments',
        type: 'line',
        source: 'app-details',
        minzoom: DETAIL_MIN,
        filter: kindIn('compartment', 'park'),
        paint: { 'line-color': p.ink, 'line-width': 1, 'line-opacity': 0.7 },
      },
      {
        id: 'app-detail-areas',
        type: 'line',
        source: 'app-details',
        minzoom: DETAIL_MIN,
        filter: kindIn('wetland', 'dove-field', 'walk-in', 'archery', 'youth', 'other', 'private'),
        paint: { 'line-color': p.ink2, 'line-width': 1.2, 'line-dasharray': [3, 2] },
      },
      {
        id: 'app-detail-roads',
        type: 'line',
        source: 'app-details',
        minzoom: 12,
        filter: kindIn('road'),
        paint: { 'line-color': p.ink2, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 16, 2] },
      },
      {
        id: 'app-detail-trails',
        type: 'line',
        source: 'app-details',
        minzoom: 12,
        filter: kindIn('trail', 'levee'),
        paint: { 'line-color': p.ink2, 'line-width': 1.2, 'line-dasharray': [2, 2] },
      },
      {
        id: 'app-detail-fences',
        type: 'line',
        source: 'app-details',
        minzoom: 13,
        filter: kindIn('fence'),
        paint: { 'line-color': p.ink2, 'line-width': 1, 'line-dasharray': [0.5, 2], 'line-opacity': 0.8 },
      },
    );
    over.push(
      {
        id: 'app-detail-points',
        type: 'circle',
        source: 'app-details',
        minzoom: 12,
        filter: ['==', ['get', 'group'], 'facility'],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 6, 15, 8],
          'circle-color': p.ink,
          'circle-stroke-color': p.surface,
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'app-detail-glyphs',
        type: 'symbol',
        source: 'app-details',
        minzoom: 12,
        filter: ['==', ['get', 'group'], 'facility'],
        layout: {
          'text-field': ['match', ['get', 'kind'], ...Object.entries(FACILITY_GLYPHS).flat(), ''] as unknown as ExpressionSpecification,
          'text-font': FONT_BOLD,
          'text-size': ['interpolate', ['linear'], ['zoom'], 12, 9, 15, 11],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: { 'text-color': p.surface },
      },
      {
        id: 'app-detail-area-labels',
        type: 'symbol',
        source: 'app-details',
        minzoom: 13,
        filter: all(['==', ['get', 'group'], 'area'], ['!', kindIn('compartment', 'park')] as FilterSpecification),
        layout: {
          'text-field': ['match', ['get', 'kind'], ...Object.entries(DETAIL_LABELS).flat(), ''] as unknown as ExpressionSpecification,
          'text-font': FONT,
          'text-size': 11,
          'text-max-width': 8,
        },
        paint: { 'text-color': p.ink2, 'text-halo-color': p.surface, 'text-halo-width': 1.5 },
      },
    );
  }

  // --- land outlines and highlights
  under.push(
    {
      id: 'app-lands-line',
      type: 'line',
      source: 'app-lands',
      filter: all(notPoint, visible),
      paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 9, 1.5, 13, 2.2] },
    },
    {
      id: 'app-lands-hover',
      type: 'line',
      source: 'app-lands',
      filter: all(notPoint, ['==', ['get', 'id'], ctx.hoverId ?? '']),
      paint: { 'line-color': color, 'line-width': 3.5 },
    },
    {
      id: 'app-lands-selected-casing',
      type: 'line',
      source: 'app-lands',
      filter: all(notPoint, ['==', ['get', 'id'], ctx.selectedId ?? '']),
      paint: { 'line-color': p.surface, 'line-width': 6, 'line-opacity': 0.9 },
    },
    {
      id: 'app-lands-selected',
      type: 'line',
      source: 'app-lands',
      filter: all(notPoint, ['==', ['get', 'id'], ctx.selectedId ?? '']),
      paint: { 'line-color': p.ink, 'line-width': 2.5 },
    },
  );

  if (o.radar) {
    sources['app-radar'] = {
      type: 'raster',
      tiles: ['https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: 'Radar: <a href="https://mesonet.agron.iastate.edu/" target="_blank" rel="noopener">Iowa Environmental Mesonet</a>',
    };
    under.push({ id: 'app-radar', type: 'raster', source: 'app-radar', paint: { 'raster-opacity': 0.7 } });
  }

  // --- reference lines (zones, counties, ecoregions)
  if (o.ecoregions) {
    sources['app-ecoregions'] = { type: 'geojson', data: dataUrl('overlays/ecoregions.geojson'), attribution: 'Ecoregions: TPWD (Gould)' };
    under.push({
      id: 'app-ecoregions-line',
      type: 'line',
      source: 'app-ecoregions',
      paint: { 'line-color': p.ink2, 'line-width': 1.5, 'line-dasharray': [4, 3] },
    });
    over.push({
      id: 'app-ecoregions-label',
      type: 'symbol',
      source: 'app-ecoregions',
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 13, 'text-max-width': 7, 'text-letter-spacing': 0.04 },
      paint: { 'text-color': p.ink2, 'text-halo-color': p.surface, 'text-halo-width': 1.5 },
    });
  }
  if (o.counties) {
    sources['app-counties'] = { type: 'geojson', data: dataUrl('overlays/counties.geojson'), attribution: 'Counties: TxDOT via TPWD' };
    under.push({
      id: 'app-counties-line',
      type: 'line',
      source: 'app-counties',
      paint: { 'line-color': p.ink2, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 10, 1], 'line-opacity': 0.7 },
    });
    over.push({
      id: 'app-counties-label',
      type: 'symbol',
      source: 'app-counties',
      minzoom: 7,
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'text-transform': 'uppercase', 'text-letter-spacing': 0.06 },
      paint: { 'text-color': p.ink2, 'text-halo-color': p.surface, 'text-halo-width': 1.5 },
    });
  }
  if (o.zones) {
    sources['app-zones'] = { type: 'geojson', data: dataUrl('overlays/zones.geojson'), attribution: 'Hunting zones: TPWD' };
    under.push({
      id: 'app-zones-line',
      type: 'line',
      source: 'app-zones',
      filter: ['==', ['get', 'type'], o.zones],
      paint: { 'line-color': p.ink, 'line-width': 2.2, 'line-opacity': 0.85 },
    });
    over.push({
      id: 'app-zones-label',
      type: 'symbol',
      source: 'app-zones',
      filter: ['==', ['get', 'type'], o.zones],
      layout: { 'text-field': ['get', 'zone'], 'text-font': FONT_BOLD, 'text-size': 14, 'text-max-width': 8 },
      paint: { 'text-color': p.ink, 'text-halo-color': p.surface, 'text-halo-width': 2 },
    });
  }

  // --- point markers and labels
  over.push(
    {
      id: 'app-centers',
      type: 'circle',
      source: 'app-centers',
      maxzoom: 10,
      filter: all(visible),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 3.5, 8, 5],
        'circle-color': color,
        'circle-stroke-color': p.surface,
        'circle-stroke-width': 1.5,
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 1, 10, 0],
        'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 1, 10, 0],
      },
    },
    {
      id: 'app-lands-point',
      type: 'circle',
      source: 'app-lands',
      minzoom: 9.5,
      filter: all(isPoint, visible),
      paint: { 'circle-radius': 7, 'circle-color': color, 'circle-stroke-color': p.surface, 'circle-stroke-width': 2 },
    },
    // Ring around the selected land's marker: at low zoom for every land, and at
    // any zoom for lands that are only a point.
    {
      id: 'app-selected-point',
      type: 'circle',
      source: 'app-centers',
      maxzoom: 10,
      filter: ['==', ['get', 'id'], ctx.selectedId ?? ''],
      paint: { 'circle-radius': 9, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': p.ink, 'circle-stroke-width': 2.5 },
    },
    {
      id: 'app-selected-approx',
      type: 'circle',
      source: 'app-centers',
      minzoom: 10,
      filter: all(['==', ['get', 'id'], ctx.selectedId ?? ''], ['==', ['get', 'pt'], true]),
      paint: { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': p.ink, 'circle-stroke-width': 2.5 },
    },
  );
  if (o.mvum) {
    sources['app-mvum'] = { type: 'geojson', data: dataUrl('overlays/mvum.geojson'), attribution: 'Forest roads: USDA Forest Service MVUM' };
    const openNow = openOnExpr(ctx.today ?? mmddInTexas());
    // Zoom must be the top-level input, so the casing gets its own ramp rather than width + 2.5.
    const routeWidth = (extra: number): ExpressionSpecification => [
      'interpolate',
      ['linear'],
      ['zoom'],
      8,
      ['match', ['get', 'kind'], 'trail', 1 + extra, 1.4 + extra],
      13,
      ['match', ['get', 'kind'], 'trail', 2.2 + extra, 3 + extra],
    ];
    const width = routeWidth(0);
    const color: ExpressionSpecification = ['match', ['get', 'vehicles'], 'highway', p.road, p.ohv];
    over.push(
      {
        id: 'app-mvum-casing',
        type: 'line',
        source: 'app-mvum',
        minzoom: 8,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': p.surface, 'line-width': routeWidth(2.5), 'line-opacity': 0.85 },
      },
      {
        id: 'app-mvum-open',
        type: 'line',
        source: 'app-mvum',
        minzoom: 8,
        filter: openNow,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': color, 'line-width': width },
      },
      {
        // Seasonal routes closed today: dashed.
        id: 'app-mvum-closed',
        type: 'line',
        source: 'app-mvum',
        minzoom: 8,
        filter: ['!', openNow],
        paint: { 'line-color': color, 'line-width': width, 'line-dasharray': [1.5, 1.5] },
      },
    );
  }
  if (o.boatRamps) {
    sources['app-ramps'] = { type: 'geojson', data: dataUrl('overlays/boat-ramps.geojson'), attribution: 'Boat ramps: TPWD' };
    over.push({
      id: 'app-ramps',
      type: 'circle',
      source: 'app-ramps',
      minzoom: 6,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 12, 5],
        'circle-color': p.ink2,
        'circle-stroke-color': p.surface,
        'circle-stroke-width': 1.5,
      },
    });
  }
  if (o.cwd) {
    sources['app-cwd'] = { type: 'geojson', data: dataUrl('overlays/cwd.geojson'), attribution: 'CWD detections: TPWD' };
    over.push({
      id: 'app-cwd',
      type: 'circle',
      source: 'app-cwd',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 4, 12, 6],
        'circle-color': p.critical,
        'circle-stroke-color': p.surface,
        'circle-stroke-width': 2,
      },
    });
  }
  over.push({
    id: 'app-labels',
    type: 'symbol',
    source: 'app-centers',
    minzoom: 6.5,
    filter: all(visible),
    layout: {
      'text-field': ['get', 'name'],
      'text-font': FONT,
      'text-size': ['interpolate', ['linear'], ['zoom'], 6.5, 11, 10, 12.5, 14, 13.5],
      'text-max-width': 9,
      'text-padding': 3,
      'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
      'text-radial-offset': 0.7,
      'text-justify': 'auto',
      'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'acres'], 0]],
    },
    paint: { 'text-color': p.ink, 'text-halo-color': p.surface, 'text-halo-width': 1.6 },
  });
  if (ctx.origin) {
    sources['app-origin'] = {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: ctx.origin } },
    };
    over.push({
      id: 'app-origin',
      type: 'circle',
      source: 'app-origin',
      paint: { 'circle-radius': 6, 'circle-color': p.ink, 'circle-stroke-color': p.surface, 'circle-stroke-width': 3 },
    });
  }
  return { sources, under, over };
}

/** The full style: basemap layers, app layers under basemap labels, basemap labels, app layers on top. */
export function composeStyle(base: StyleSpecification, ctx: StyleContext): StyleSpecification {
  const { sources, under, over } = appLayers(ctx);
  const firstSymbol = base.layers.findIndex((l) => l.type === 'symbol');
  const split = firstSymbol < 0 ? base.layers.length : firstSymbol;
  return {
    ...base,
    glyphs: base.glyphs ?? GLYPHS,
    sources: { ...base.sources, ...sources },
    layers: [...base.layers.slice(0, split), ...under, ...base.layers.slice(split), ...over],
  };
}

/** Layers that respond to clicks, in priority order. */
export const CLICK_LAYERS = {
  points: ['app-detail-points', 'app-ramps', 'app-cwd', 'app-mvum-open', 'app-mvum-closed'],
  lands: ['app-lands-point', 'app-centers', 'app-lands-fill', 'app-lands-closed'],
  areas: ['app-detail-nohunt', 'app-detail-private'],
};
