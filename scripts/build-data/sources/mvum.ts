/**
 * Forest Service Motor Vehicle Use Map (MVUM) roads and trails for the
 * national forests and grasslands in Texas. Only the routes on the MVUM are
 * open to motor vehicles, by vehicle class and season; every other road and
 * trail on national forest land is closed to them (36 CFR 212.56).
 */
import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, Geometry, LineString, MultiLineString } from 'geojson';
import type { MvumProps, MvumVehicles } from '../../../src/types.ts';
import { arcgisQuery } from '../arcgis.ts';
import type { Polygonal } from '../geo.ts';
import { log, titleCase } from '../util.ts';

const MVUM = 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer';
const LAYERS = { road: `${MVUM}/1`, trail: `${MVUM}/2` } as const;
/** National Forests and Grasslands in Texas, and the Cibola districts that run Rita Blanca and McClellan Creek grasslands. */
const WHERE = "forestname = 'National Forests in Texas' OR adminorg IN ('030306', '030307')";
const COMMON_FIELDS = [
  'id',
  'name',
  'mvum_symbol_name',
  'passengervehicle_datesopen',
  'highclearancevehicle_datesopen',
  'truck_datesopen',
  'atv_datesopen',
  'motorcycle_datesopen',
  'otherwheeled_ohv_datesopen',
  'districtname',
];
/** The trail layer has no maintenance level or surface. */
const FIELDS = {
  road: [...COMMON_FIELDS, 'operationalmaintlevel', 'surfacetype'].join(','),
  trail: COMMON_FIELDS.join(','),
} as const;

interface Attrs {
  id?: string | null;
  name?: string | null;
  mvum_symbol_name?: string | null;
  passengervehicle_datesopen?: string | null;
  highclearancevehicle_datesopen?: string | null;
  truck_datesopen?: string | null;
  atv_datesopen?: string | null;
  motorcycle_datesopen?: string | null;
  otherwheeled_ohv_datesopen?: string | null;
  operationalmaintlevel?: string | null;
  surfacetype?: string | null;
  districtname?: string | null;
}

/** "09/01-02/15" (or several, comma-separated) → [[901, 215]]. */
export function parseOpenDates(s: string | null | undefined): [number, number][] {
  const out: [number, number][] = [];
  for (const m of (s ?? '').matchAll(/(\d{1,2})\/(\d{1,2})\s*-\s*(\d{1,2})\/(\d{1,2})/g)) {
    const a = Number(m[1]) * 100 + Number(m[2]);
    const b = Number(m[3]) * 100 + Number(m[4]);
    if (a >= 101 && a <= 1231 && b >= 101 && b <= 1231) out.push([a, b]);
  }
  return out;
}

export function vehicleClass(symbolName: string): MvumVehicles {
  if (/highway legal/i.test(symbolName)) return 'highway';
  if (/all vehicles/i.test(symbolName)) return 'all';
  return 'ohv';
}

/** "AGG - CRUSHED AGGREGATE OR GRAVEL" → "gravel". */
export function surfaceWord(surface: string | null | undefined): string | undefined {
  const code = (surface ?? '').split(' - ')[0].trim().toUpperCase();
  if (!code) return undefined;
  if (/^(AC|BST|P|PCC|CSOIL)$/.test(code)) return code === 'CSOIL' ? 'improved dirt' : 'paved';
  if (code === 'AGG') return 'gravel';
  if (code === 'IMP') return 'improved dirt';
  if (code === 'NAT') return 'dirt';
  return undefined;
}

/** The open dates of the route's main vehicle class. */
function openDates(a: Attrs, kind: 'road' | 'trail'): [number, number][] {
  const order =
    kind === 'road'
      ? [a.passengervehicle_datesopen, a.highclearancevehicle_datesopen, a.truck_datesopen, a.atv_datesopen, a.otherwheeled_ohv_datesopen]
      : [a.atv_datesopen, a.motorcycle_datesopen, a.otherwheeled_ohv_datesopen, a.highclearancevehicle_datesopen];
  for (const s of order) {
    const d = parseOpenDates(s);
    if (d.length) return d;
  }
  return [];
}

export function toMvumProps(a: Attrs, kind: 'road' | 'trail'): MvumProps | null {
  const open = openDates(a, kind);
  if (!open.length) return null;
  const name = (a.name ?? '').trim();
  const num = (a.id ?? '').trim();
  const props: MvumProps = { num, kind, vehicles: vehicleClass(a.mvum_symbol_name ?? ''), s1: open[0][0], e1: open[0][1] };
  if (open[1]) [props.s2, props.e2] = open[1];
  if (name && name.toUpperCase() !== num.toUpperCase()) props.name = titleCase(name);
  const surface = surfaceWord(a.surfacetype);
  if (surface) props.surface = surface;
  if (/^2\b/.test((a.operationalmaintlevel ?? '').trim())) props.highClearance = true;
  const district = (a.districtname ?? '').replace(/ Ranger District$/, '').trim();
  if (district) props.district = district;
  return props;
}

/** A point on the route, to test which state it is in. */
function midpoint(g: LineString | MultiLineString): [number, number] | null {
  const line = g.type === 'LineString' ? g.coordinates : g.coordinates[0];
  if (!line?.length) return null;
  const c = line[Math.floor(line.length / 2)];
  return [c[0], c[1]];
}

export async function loadMvum(texas: Polygonal | null): Promise<FeatureCollection<LineString | MultiLineString, MvumProps>> {
  log('USFS Motor Vehicle Use Maps');
  const features: Feature<LineString | MultiLineString, MvumProps>[] = [];
  for (const kind of ['road', 'trail'] as const) {
    const raw = await arcgisQuery<Attrs>(LAYERS[kind], { where: WHERE, outFields: FIELDS[kind], maxAllowableOffset: 0.00005, geometryPrecision: 5, batchSize: 200 });
    let skipped = 0;
    for (const f of raw) {
      const g = f.geometry as Geometry | null;
      if (!g || (g.type !== 'LineString' && g.type !== 'MultiLineString')) continue;
      const mid = midpoint(g);
      // The Cibola districts reach into New Mexico and Oklahoma.
      if (!mid || (texas && !turf.booleanPointInPolygon(mid, texas))) continue;
      const props = toMvumProps(f.properties ?? {}, kind);
      if (!props) {
        skipped++;
        continue;
      }
      features.push({ type: 'Feature', geometry: g, properties: props });
    }
    if (skipped) log(`  ${skipped} ${kind}s without open dates skipped`);
  }
  log(`  ${features.length} roads and trails in Texas`);
  return { type: 'FeatureCollection', features };
}
