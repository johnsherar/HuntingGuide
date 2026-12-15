import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { fetchJson, log } from './util.ts';

export interface ArcgisQuery {
  where?: string;
  outFields?: string;
  /** Request geometry (default true). */
  geometry?: boolean;
  /** Server-side generalization tolerance in output units (degrees). */
  maxAllowableOffset?: number;
  /** Decimal places for coordinates (5 ≈ 1 m). */
  geometryPrecision?: number;
  /** Features per request. Keep small for heavy polygons. */
  batchSize?: number;
  /** Minimum ms between requests (PAD-US limits large-geometry calls to 60/min). */
  throttleMs?: number;
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');
}

/**
 * Query every feature of an ArcGIS REST layer as GeoJSON (WGS84).
 * Uses returnIdsOnly + objectIds batches, which works on both ArcGIS Online
 * hosted services and ArcGIS Server map services.
 */
export async function arcgisQuery<P = Record<string, any>>(
  layerUrl: string,
  q: ArcgisQuery = {},
): Promise<Feature<Geometry, P>[]> {
  const where = q.where ?? '1=1';
  const idsRes = await fetchJson<{ objectIds?: number[]; objectIdFieldName?: string }>(
    `${layerUrl}/query?${qs({ where, returnIdsOnly: true, f: 'json' })}`,
    { throttleMs: q.throttleMs },
  );
  const ids = (idsRes.objectIds ?? []).slice().sort((a, b) => a - b);
  if (!ids.length) return [];
  const batch = q.batchSize ?? 100;
  const out: Feature<Geometry, P>[] = [];
  for (let i = 0; i < ids.length; i += batch) {
    const chunk = ids.slice(i, i + batch);
    const url = `${layerUrl}/query?${qs({
      objectIds: chunk.join(','),
      outFields: q.outFields ?? '*',
      returnGeometry: q.geometry ?? true,
      outSR: 4326,
      maxAllowableOffset: q.maxAllowableOffset,
      geometryPrecision: q.geometryPrecision ?? 5,
      f: 'geojson',
    })}`;
    const fc = await fetchJson<FeatureCollection<Geometry, P>>(url, { throttleMs: q.throttleMs });
    out.push(...(fc.features ?? []));
  }
  log(`  ${layerUrl.replace(/^https?:\/\//, '').slice(0, 90)} [${where.slice(0, 60)}] → ${out.length}`);
  return out;
}

/** Attributes (no geometry) of the features within `distanceM` meters of a point. */
export async function arcgisNear<P = Record<string, any>>(
  layerUrl: string,
  pt: [number, number],
  distanceM: number,
  outFields: string,
  throttleMs?: number,
): Promise<P[]> {
  const url = `${layerUrl}/query?${qs({
    geometry: `${pt[0]},${pt[1]}`,
    geometryType: 'esriGeometryPoint',
    inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects',
    distance: distanceM,
    units: 'esriSRUnit_Meter',
    outFields,
    returnGeometry: false,
    f: 'json',
  })}`;
  const res = await fetchJson<{ features?: { attributes: P }[] }>(url, { throttleMs });
  return (res.features ?? []).map((f) => f.attributes);
}

export const SERVICES = {
  tpwdLocator: 'https://tpwd.texas.gov/arcgis/rest/services/Wildlife/TPWD_PublicHuntLocatorMap/MapServer',
  tpwdHosted: 'https://services1.arcgis.com/1mtXwieMId59thmg/arcgis/rest/services',
  padusFee: 'https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Fee_Managers_PADUS/FeatureServer/0',
  usaceTulsaFee: 'https://services8.arcgis.com/GvI5dZtQIoT0Fznq/arcgis/rest/services/SiteAreaFee/FeatureServer/1',
  tigerStates: 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0',
} as const;

export const tpwdHostedLayer = (name: string, layer = 0) => `${SERVICES.tpwdHosted}/${name}/FeatureServer/${layer}`;
