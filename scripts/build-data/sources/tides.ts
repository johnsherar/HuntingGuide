/**
 * NOAA CO-OPS tide stations near each land.
 *
 * The station lists cover the whole country (about 3 MB), so the Texas
 * stations and the ones near each land are worked out here. The browser asks
 * CO-OPS for the predictions and water levels themselves (it allows CORS).
 */
import * as turf from '@turf/turf';
import type { LandFeature, TideStation, TidesFile } from '../../../src/types.ts';
import { fetchJson, log } from '../util.ts';

const MDAPI = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json';
/** Stations within this distance (miles) of a land's boundary are listed for it. */
export const TIDE_MILES = 10;
const MAX_STATIONS = 3;

interface MdStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  state?: string;
  /** R: reference (harmonic) station, S: subordinate (highs and lows only). */
  type?: string;
}

/** NOAA lists a few names in capitals: "PORT O'CONNOR, MATAGORDA BAY" → "Port O'Connor, Matagorda Bay". */
export function tidyStationName(name: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  if (/[a-z]/.test(n)) return n;
  return n.toLowerCase().replace(/(^|[\s,(/-])([a-z])/g, (_, sep: string, c: string) => sep + c.toUpperCase()).replace(/\bO'([a-z])/g, (_, c: string) => `O'${c.toUpperCase()}`);
}

export function texasStations(predictions: MdStation[], waterLevels: MdStation[]): TideStation[] {
  const measured = new Set(waterLevels.filter((s) => s.state === 'TX').map((s) => String(s.id)));
  return predictions
    .filter((s) => s.state === 'TX' && /^\d{7}$/.test(String(s.id)) && Number.isFinite(s.lat) && Number.isFinite(s.lng))
    .map((s) => ({
      id: String(s.id),
      name: tidyStationName(String(s.name)),
      lat: Math.round(s.lat * 1e4) / 1e4,
      lon: Math.round(s.lng * 1e4) / 1e4,
      harmonic: s.type === 'R',
      measured: measured.has(String(s.id)),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Miles from a station to a land: 0 inside it, else to the nearest edge (or to the point). */
export function stationMiles(land: LandFeature, st: TideStation): number {
  const pt: [number, number] = [st.lon, st.lat];
  const g = land.geometry;
  if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
    return Math.max(0, turf.pointToPolygonDistance(turf.point(pt), g, { units: 'miles' }));
  }
  return turf.distance(turf.point(pt), turf.point(land.properties.center), { units: 'miles' });
}

/** Up to three stations near each land, nearest first. */
export function stationsNear(lands: LandFeature[], stations: TideStation[], miles = TIDE_MILES): TidesFile['lands'] {
  const pad = (miles * 1.609344) / 111; // degrees of latitude; longitude is looser, which is fine for a prefilter
  const out: TidesFile['lands'] = {};
  for (const land of lands) {
    // Dove fields are inland farm leases, and a withheld location has no true boundary.
    if (land.properties.locationWithheld || land.properties.category === 'dove') continue;
    const [w, s, e, n] = land.properties.bbox;
    const near: [string, number][] = [];
    for (const st of stations) {
      if (st.lon < w - pad * 1.2 || st.lon > e + pad * 1.2 || st.lat < s - pad || st.lat > n + pad) continue;
      const d = stationMiles(land, st);
      if (d <= miles) near.push([st.id, Math.round(d * 10) / 10]);
    }
    if (near.length) out[land.properties.id] = near.sort((a, b) => a[1] - b[1]).slice(0, MAX_STATIONS);
  }
  return out;
}

export async function loadTides(lands: LandFeature[]): Promise<TidesFile> {
  log('NOAA tide stations');
  const [pred, wl] = await Promise.all([
    fetchJson<{ stations: MdStation[] }>(`${MDAPI}?type=tidepredictions`),
    fetchJson<{ stations: MdStation[] }>(`${MDAPI}?type=waterlevels`),
  ]);
  const all = texasStations(pred.stations ?? [], wl.stations ?? []);
  const landStations = stationsNear(lands, all);
  const used = new Set(Object.values(landStations).flatMap((list) => list.map(([id]) => id)));
  const stations = Object.fromEntries(all.filter((s) => used.has(s.id)).map((s) => [s.id, s]));
  log(`  ${all.length} Texas stations; ${Object.keys(landStations).length} lands within ${TIDE_MILES} miles of one (${used.size} stations)`);
  return { stations, lands: landStations };
}
