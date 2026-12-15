/** Loading of the static data files the build pipeline writes to public/data. */
import type { FeatureCollection, Point } from 'geojson';
import type { CropsFile, DataMeta, DrawnHuntsFile, LandCollection, ReservoirInfo, TidesFile } from '../types.ts';

/** Absolute URL of a data file. MapLibre fetches from a worker, so relative URLs would break. */
export function dataUrl(path: string): string {
  return new URL(`${import.meta.env.BASE_URL}data/${path}`, window.location.href).href;
}

const cache = new Map<string, Promise<unknown>>();

export function getJson<T>(path: string): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = fetch(dataUrl(path)).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${path} (HTTP ${r.status})`);
      return r.json();
    });
    cache.set(path, p);
    p.catch(() => cache.delete(path));
  }
  return p as Promise<T>;
}

export interface TaxonRef {
  id: number;
  name: string;
  common: string;
}

export type BoatRampCollection = FeatureCollection<Point, { name: string; water: string }>;
export type CwdCollection = FeatureCollection<
  Point,
  { season: string; year: number; species: string; source: string; county: string; zone?: string }
>;

export const loadLands = () => getJson<LandCollection>('lands.geojson');
export const loadMeta = () => getJson<DataMeta>('meta.json');
export const loadReservoirs = () => getJson<Record<string, ReservoirInfo>>('reservoirs.json');
export const loadTaxa = () => getJson<Record<string, TaxonRef[]>>('taxa.json');
export const loadBoatRamps = () => getJson<BoatRampCollection>('overlays/boat-ramps.geojson');
export const loadCwd = () => getJson<CwdCollection>('overlays/cwd.geojson');
export const loadDrawnHunts = () => getJson<DrawnHuntsFile>('drawn-hunts.json');
export const loadCrops = () => getJson<CropsFile>('crops.json');
export const loadTides = () => getJson<TidesFile>('tides.json');
