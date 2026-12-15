import type { Geometry, Position } from 'geojson';

export type LngLat = [number, number];

const R_MILES = 3958.8;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in miles. */
export function haversineMiles(a: LngLat, b: LngLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R_MILES * Math.asin(Math.min(1, Math.sqrt(s)));
}

function pointInRing(pt: LngLat, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInPolygon(pt: LngLat, rings: Position[][]): boolean {
  if (!rings.length || !pointInRing(pt, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) if (pointInRing(pt, rings[i])) return false;
  return true;
}

export function containsPoint(geom: Geometry, pt: LngLat): boolean {
  if (geom.type === 'Polygon') return pointInPolygon(pt, geom.coordinates);
  if (geom.type === 'MultiPolygon') return geom.coordinates.some((p) => pointInPolygon(pt, p));
  return false;
}

/** Distance from a point to a segment in miles (equirectangular projection, fine at these scales). */
function segmentMiles(p: LngLat, a: Position, b: Position): number {
  const k = Math.cos(toRad(p[1]));
  const ax = (a[0] - p[0]) * k;
  const ay = a[1] - p[1];
  const bx = (b[0] - p[0]) * k;
  const by = b[1] - p[1];
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.sqrt(x * x + y * y) * 69.172;
}

/**
 * Shortest distance (miles) from a point to a geometry: 0 inside a polygon,
 * otherwise the distance to the nearest edge.
 */
export function distanceToGeometry(pt: LngLat, geom: Geometry, bbox?: number[]): number {
  if (geom.type === 'Point') return haversineMiles(pt, geom.coordinates as LngLat);
  if (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon') return Infinity;
  if (bbox && pt[0] >= bbox[0] && pt[0] <= bbox[2] && pt[1] >= bbox[1] && pt[1] <= bbox[3] && containsPoint(geom, pt)) return 0;
  if (!bbox && containsPoint(geom, pt)) return 0;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let best = Infinity;
  // Every ring counts: from inside a hole (a private inholding) the nearest public edge is the hole's.
  for (const poly of polys) {
    for (const ring of poly) {
      for (let i = 1; i < ring.length; i++) {
        const d = segmentMiles(pt, ring[i - 1], ring[i]);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

export function bboxAround(center: LngLat, miles: number): [number, number, number, number] {
  const dLat = miles / 69;
  const dLon = miles / (69 * Math.cos(toRad(center[1])));
  return [center[0] - dLon, center[1] - dLat, center[0] + dLon, center[1] + dLat];
}

export function formatCoord(pt: LngLat): string {
  return `${pt[1].toFixed(5)}, ${pt[0].toFixed(5)}`;
}

/** Texas time zone heuristic: El Paso and Hudspeth counties are on Mountain Time. */
export function texasTimeZone(pt: LngLat): string {
  return pt[0] < -104.92 ? 'America/Denver' : 'America/Chicago';
}
