import * as turf from '@turf/turf';
import type { Feature, Geometry, MultiPolygon, Point, Polygon, Position } from 'geojson';
import polylabel from 'polylabel';

export type Polygonal = Polygon | MultiPolygon;

const SQ_M_PER_ACRE = 4046.8564224;

function validRing(ring: Position[]): boolean {
  return Array.isArray(ring) && ring.length >= 4;
}

/** Normalize any geometry to Polygon/MultiPolygon, dropping degenerate rings. */
export function toPolygonal(geom: Geometry | null | undefined): Polygonal | null {
  if (!geom) return null;
  if (geom.type === 'Polygon') {
    const rings = geom.coordinates.filter(validRing);
    return rings.length ? { type: 'Polygon', coordinates: rings } : null;
  }
  if (geom.type === 'MultiPolygon') {
    const polys = geom.coordinates.map((p) => p.filter(validRing)).filter((p) => p.length);
    if (!polys.length) return null;
    return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
  }
  if (geom.type === 'GeometryCollection') {
    return mergePolygons(geom.geometries.map(toPolygonal));
  }
  return null;
}

/** Concatenate polygons into a single (Multi)Polygon without dissolving. */
export function mergePolygons(geoms: (Polygonal | null | undefined)[]): Polygonal | null {
  const polys: Position[][][] = [];
  for (const g of geoms) {
    if (!g) continue;
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else polys.push(...g.coordinates);
  }
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

export function acresOf(geom: Polygonal): number {
  return turf.area(turf.feature(geom)) / SQ_M_PER_ACRE;
}

/** A visually central point guaranteed to be inside the largest polygon part. */
export function labelPoint(geom: Polygonal | Point): [number, number] {
  if (geom.type === 'Point') return [geom.coordinates[0], geom.coordinates[1]];
  const parts = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let best = parts[0];
  let bestArea = -1;
  for (const p of parts) {
    const a = turf.area(turf.polygon(p));
    if (a > bestArea) {
      bestArea = a;
      best = p;
    }
  }
  try {
    const pt = polylabel(best as number[][][], 0.0005);
    if (Number.isFinite(pt[0]) && Number.isFinite(pt[1])) return [round(pt[0], 5), round(pt[1], 5)];
  } catch {
    /* fall through */
  }
  const c = turf.centroid(turf.feature(geom)).geometry.coordinates;
  return [round(c[0], 5), round(c[1], 5)];
}

export function bboxOf(geom: Geometry): [number, number, number, number] {
  const b = turf.bbox(turf.feature(geom));
  return [round(b[0], 5), round(b[1], 5), round(b[2], 5), round(b[3], 5)];
}

export function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

/** Round coordinates and drop consecutive duplicate vertices. */
export function roundGeom<G extends Geometry>(geom: G, d = 5): G {
  const rp = (p: Position): Position => [round(p[0], d), round(p[1], d)];
  const ring = (r: Position[]): Position[] => {
    const out: Position[] = [];
    for (const p of r) {
      const q = rp(p);
      const last = out[out.length - 1];
      if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
    }
    return out;
  };
  switch (geom.type) {
    case 'Point':
      return { ...geom, coordinates: rp(geom.coordinates) };
    case 'MultiPoint':
      return { ...geom, coordinates: geom.coordinates.map(rp) };
    case 'LineString':
      return { ...geom, coordinates: ring(geom.coordinates) };
    case 'MultiLineString':
      return { ...geom, coordinates: geom.coordinates.map(ring) };
    case 'Polygon':
      return { ...geom, coordinates: geom.coordinates.map(ring).filter(validRing) };
    case 'MultiPolygon':
      return {
        ...geom,
        coordinates: geom.coordinates.map((p) => p.map(ring).filter(validRing)).filter((p) => p.length),
      };
    default:
      return geom;
  }
}

export function simplifyGeom<G extends Geometry>(geom: G, tolerance: number): G {
  if (tolerance <= 0) return geom;
  try {
    return turf.simplify(turf.feature(geom), { tolerance, highQuality: false, mutate: false }).geometry as G;
  } catch {
    return geom;
  }
}

/** Texas, padded slightly: [west, south, east, north]. */
export const TEXAS_BBOX: [number, number, number, number] = [-106.7, 25.8, -93.5, 36.55];

export function bboxIntersects(a: number[], b: number[]): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** Spatial lookup of named polygons (counties, ecoregions, zones). */
export class PolygonIndex {
  private items: { name: string; geom: Polygonal; bbox: number[] }[] = [];

  constructor(features: Feature<Geometry, Record<string, any>>[], nameOf: (p: Record<string, any>) => string) {
    for (const f of features) {
      const geom = toPolygonal(f.geometry);
      const name = nameOf(f.properties ?? {});
      if (geom && name) this.items.push({ name, geom, bbox: turf.bbox(turf.feature(geom)) });
    }
  }

  /** Names of polygons intersecting the geometry. */
  namesFor(geom: Geometry): string[] {
    const bb = turf.bbox(turf.feature(geom));
    const target = turf.feature(geom);
    const names = new Set<string>();
    for (const it of this.items) {
      if (!bboxIntersects(bb, it.bbox)) continue;
      try {
        if (turf.booleanIntersects(target, turf.feature(it.geom))) names.add(it.name);
      } catch {
        names.add(it.name);
      }
    }
    return [...names].sort();
  }

  /** Name of the polygon containing a point. */
  nameAt(pt: [number, number]): string | undefined {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return undefined;
    const p = turf.point(pt);
    for (const it of this.items) {
      if (pt[0] < it.bbox[0] || pt[0] > it.bbox[2] || pt[1] < it.bbox[1] || pt[1] > it.bbox[3]) continue;
      if (turf.booleanPointInPolygon(p, turf.feature(it.geom))) return it.name;
    }
    return undefined;
  }
}

/** Clip a polygon to another polygon (e.g. a lake that straddles the Texas–Oklahoma line). */
export function clipTo(geom: Polygonal, clip: Polygonal): Polygonal | null {
  try {
    const res = turf.intersect(turf.featureCollection([turf.feature(geom), turf.feature(clip)]));
    return res ? toPolygonal(res.geometry) : null;
  } catch {
    return geom;
  }
}

/**
 * Longitude/latitude (NAD83 ≈ WGS84) to CONUS Albers Equal Area meters
 * (EPSG:5070), the grid of the USDA Cropland Data Layer. Snyder (1987) eq. 14-1 to 14-4.
 */
export function toConusAlbers([lon, lat]: [number, number]): [number, number] {
  const a = 6378137;
  const f = 1 / 298.257222101;
  const e2 = 2 * f - f * f;
  const e = Math.sqrt(e2);
  const rad = Math.PI / 180;
  const m = (phi: number) => Math.cos(phi) / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const q = (phi: number) => {
    const s = Math.sin(phi);
    return (1 - e2) * (s / (1 - e2 * s * s) - (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s)));
  };
  const [phi0, phi1, phi2, lam0] = [23 * rad, 29.5 * rad, 45.5 * rad, -96 * rad];
  const m1 = m(phi1);
  const m2 = m(phi2);
  const n = (m1 * m1 - m2 * m2) / (q(phi2) - q(phi1));
  const C = m1 * m1 + n * q(phi1);
  const rho = (phi: number) => (a * Math.sqrt(C - n * q(phi))) / n;
  const theta = n * (lon * rad - lam0);
  const r = rho(lat * rad);
  return [r * Math.sin(theta), rho(phi0) - r * Math.cos(theta)];
}
