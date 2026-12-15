/**
 * Live field conditions fetched in the browser: USGS stream gauges, the U.S.
 * Drought Monitor class at a point, and iNaturalist game sightings. All of
 * these services send CORS headers and need no key.
 */
import type { Feature, FeatureCollection, Point } from 'geojson';
import type { LandFeature } from '../types.ts';
import type { TaxonRef } from './data.ts';
import { distanceToGeometry, type LngLat } from './geo.ts';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** Pad a bbox by roughly `miles` on every side. */
function padBbox(b: [number, number, number, number], miles: number): [number, number, number, number] {
  const lat = (b[1] + b[3]) / 2;
  const dLat = miles / 69;
  const dLon = miles / (69 * Math.cos((lat * Math.PI) / 180));
  return [b[0] - dLon, b[1] - dLat, b[2] + dLon, b[3] + dLat];
}

// ---------------------------------------------------------------------------
// USGS Water Data OGC API

const USGS = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections';

export interface Reading {
  value: number;
  unit: string;
  time: string;
}

export interface Gauge {
  id: string;
  siteNo: string;
  name: string;
  lngLat: LngLat;
  /** Miles from the land boundary (0 when inside). */
  distance: number;
  flow?: Reading;
  stage?: Reading;
  url: string;
}

interface OgcLatest {
  features: {
    geometry: Point | null;
    properties: { monitoring_location_id: string; parameter_code: string; value: string | null; unit_of_measure: string; time: string };
  }[];
}

const STALE_MS = 7 * 24 * 3600_000;

async function latest(bbox: number[], code: string, signal?: AbortSignal) {
  const url = `${USGS}/latest-continuous/items?bbox=${bbox.map((v) => v.toFixed(4)).join(',')}&parameter_code=${code}&f=json&limit=500`;
  const data = await getJson<OgcLatest>(url, signal);
  return data.features;
}

/** Stream-flow and gage-height readings within about 10 miles of a land, nearest first. */
export async function fetchGauges(land: LandFeature, signal?: AbortSignal, max = 8): Promise<Gauge[]> {
  const bbox = padBbox(land.properties.bbox, 10);
  const [flows, stages] = await Promise.all([latest(bbox, '00060', signal), latest(bbox, '00065', signal)]);
  const byId = new Map<string, Gauge>();
  const now = Date.now();
  for (const [list, key] of [
    [flows, 'flow'],
    [stages, 'stage'],
  ] as const) {
    for (const f of list) {
      const p = f.properties;
      const value = Number(p.value);
      if (!f.geometry || p.value == null || !Number.isFinite(value) || value < -900) continue;
      if (now - Date.parse(p.time) > STALE_MS) continue;
      const id = p.monitoring_location_id;
      let g = byId.get(id);
      if (!g) {
        const lngLat = f.geometry.coordinates as LngLat;
        const siteNo = id.replace(/^USGS-/, '');
        g = {
          id,
          siteNo,
          name: siteNo,
          lngLat,
          distance: distanceToGeometry(lngLat, land.geometry, land.properties.bbox),
          url: `https://waterdata.usgs.gov/monitoring-location/${siteNo}/`,
        };
        byId.set(id, g);
      }
      g[key] = { value, unit: p.unit_of_measure, time: p.time };
    }
  }
  const gauges = [...byId.values()].filter((g) => g.distance <= 10).sort((a, b) => a.distance - b.distance).slice(0, max);
  if (gauges.length) {
    try {
      const filter = `id IN (${gauges.map((g) => `'${g.id}'`).join(',')})`;
      const url =
        `${USGS}/monitoring-locations/items?f=json&filter-lang=cql-text&limit=${gauges.length}` +
        `&properties=monitoring_location_name&filter=${encodeURIComponent(filter)}`;
      const names = await getJson<{ features: { id: string; properties: { monitoring_location_name?: string } }[] }>(url, signal);
      const lookup = new Map(names.features.map((f) => [f.id, f.properties.monitoring_location_name]));
      for (const g of gauges) g.name = tidyGaugeName(lookup.get(g.id) ?? g.siteNo);
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      /* names are optional */
    }
  }
  return gauges;
}

/** "TRINITY RV AT ROMAYOR, TX" -> "Trinity Rv at Romayor, TX" */
function tidyGaugeName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(At|Nr|Near|Abv|Blw|Above|Below|And|Of|The|On)\b/g, (m) => m.toLowerCase())
    .replace(/,\s*tx\b/i, ', TX');
}

// ---------------------------------------------------------------------------
// U.S. Drought Monitor (weekly), via the Esri Living Atlas feature service

export const DROUGHT_LAYER =
  'https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/US_Drought_Intensity_v1/FeatureServer/3';

/** GeoJSON of current drought polygons clipped to a Texas envelope (for the map overlay). */
export const DROUGHT_TEXAS_URL =
  `${DROUGHT_LAYER}/query?where=1%3D1&geometry=-106.7,25.8,-93.5,36.6&geometryType=esriGeometryEnvelope&inSR=4326` +
  '&spatialRel=esriSpatialRelIntersects&outFields=dm&outSR=4326&maxAllowableOffset=0.01&geometryPrecision=3&f=geojson';

export interface DroughtAtPoint {
  /** 0–4 for D0–D4, or null when the point is not in drought. */
  dm: number | null;
  /** Map valid date (epoch ms), when known. */
  date: number | null;
}

export async function fetchDrought(pt: LngLat, signal?: AbortSignal): Promise<DroughtAtPoint> {
  const url =
    `${DROUGHT_LAYER}/query?geometry=${pt[0].toFixed(4)},${pt[1].toFixed(4)}&geometryType=esriGeometryPoint&inSR=4326` +
    '&spatialRel=esriSpatialRelIntersects&outFields=dm,ddate&returnGeometry=false&f=json';
  const data = await getJson<{ features?: { attributes: { dm: number; ddate: number } }[]; error?: { message: string } }>(url, signal);
  if (data.error) throw new Error(data.error.message);
  const feats = data.features ?? [];
  if (!feats.length) {
    // Not in drought. Ask for the map date so the answer can say "as of".
    const any = await getJson<{ features?: { attributes: { ddate: number } }[] }>(
      `${DROUGHT_LAYER}/query?where=1%3D1&outFields=ddate&returnGeometry=false&resultRecordCount=1&f=json`,
      signal,
    ).catch(() => ({ features: [] }));
    return { dm: null, date: any.features?.[0]?.attributes.ddate ?? null };
  }
  const worst = feats.reduce((a, b) => (b.attributes.dm > a.attributes.dm ? b : a));
  return { dm: worst.attributes.dm, date: worst.attributes.ddate };
}

// ---------------------------------------------------------------------------
// iNaturalist

export interface SpeciesCount {
  taxonId: number;
  name: string;
  common: string;
  count: number;
  /** Taxon ids of every ancestor, used to sort species into game groups. */
  ancestorIds: number[];
}

export interface Sightings {
  total: number;
  species: SpeciesCount[];
  url: string;
}

/** Research-grade and needs-ID observations of game taxa within `radiusKm`, since `since` (YYYY-MM-DD). */
export async function fetchSightings(
  pt: LngLat,
  taxa: TaxonRef[],
  since: string,
  radiusKm = 16,
  signal?: AbortSignal,
): Promise<Sightings> {
  const ids = [...new Set(taxa.map((t) => t.id))].join(',');
  const q = `lat=${pt[1].toFixed(4)}&lng=${pt[0].toFixed(4)}&radius=${radiusKm}&taxon_id=${ids}&d1=${since}`;
  const url = `https://api.inaturalist.org/v1/observations/species_counts?${q}&quality_grade=research,needs_id&per_page=100`;
  const data = await getJson<{
    total_results: number;
    results: { count: number; taxon: { id: number; name: string; preferred_common_name?: string; ancestor_ids?: number[] } }[];
  }>(url, signal);
  return {
    total: data.total_results,
    species: data.results.map((r) => ({
      taxonId: r.taxon.id,
      name: r.taxon.name,
      common: r.taxon.preferred_common_name ?? r.taxon.name,
      count: r.count,
      ancestorIds: r.taxon.ancestor_ids ?? [r.taxon.id],
    })),
    url: `https://www.inaturalist.org/observations?${q.replace('taxon_id', 'taxon_ids')}&subview=map`,
  };
}

// ---------------------------------------------------------------------------
// Static point layers near a land

export interface Nearby<P> {
  props: P;
  lngLat: LngLat;
  distance: number;
}

export function nearbyPoints<P>(fc: FeatureCollection<Point, P>, land: LandFeature, maxMiles: number): Nearby<P>[] {
  const box = padBbox(land.properties.bbox, maxMiles);
  const out: Nearby<P>[] = [];
  for (const f of fc.features as Feature<Point, P>[]) {
    const ll = f.geometry.coordinates as LngLat;
    if (ll[0] < box[0] || ll[0] > box[2] || ll[1] < box[1] || ll[1] > box[3]) continue;
    const distance = distanceToGeometry(ll, land.geometry, land.properties.bbox);
    if (distance <= maxMiles) out.push({ props: f.properties, lngLat: ll, distance });
  }
  return out.sort((a, b) => a.distance - b.distance);
}
