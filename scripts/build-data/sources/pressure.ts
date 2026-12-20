/**
 * Hunting pressure: how crowded a place is likely to be.
 *
 * No agency counts hunters on every unit, so three measures are combined, each labelled in the app:
 *  1. Reported hunting visits (federal units only), from the FY 2024 Interagency Recreation
 *     Visitation Data Report, Table B (activity participation by reporting unit). The Corps reports
 *     "Not Recorded" for hunting at every Texas lake, and TPWD publishes no unit counts.
 *  2. TPWD drawn hunts: hunters and hunt periods in the latest season (from drawn-hunts.json).
 *  3. Local demand, for every place open without a draw: people living within 60 miles (2020
 *     census, population-weighted tract centers, Texas and its neighbors) per acre of
 *     public hunting land open without a draw within the same 60 miles.
 */
import type { DrawnHuntsFile, LandFeature, LandProps, Pressure } from '../../../src/types.ts';
import { demandStep } from '../../../src/lib/pressure.ts';
import { fetchText, log } from '../util.ts';

export const VISITS_REPORT = {
  year: 'FY 2024',
  name: 'FY 2024 Interagency Recreation Visitation Data Report (Table B)',
  url: 'https://ridb.recreation.gov/downloads/FY2024%20Interagency%20Recreation%20Visitation%20Data%20Report.pdf',
};

/** Hunting visits in FY 2024 by land id, transcribed from Table B. */
export const HUNTING_VISITS: Record<string, number> = {
  'usfws-aransas-national-wildlife-refuge': 4144,
  'usfws-balcones-canyonlands-national-wildlife-refuge': 514,
  'usfws-big-boggy-national-wildlife-refuge': 1750,
  'usfws-brazoria-national-wildlife-refuge': 2650,
  'usfws-buffalo-lake-national-wildlife-refuge': 3,
  'usfws-hagerman-national-wildlife-refuge': 433,
  'usfws-jocelyn-nungaray-national-wildlife-refuge': 11042,
  'usfws-laguna-atascosa-national-wildlife-refuge': 4400,
  'usfws-lower-rio-grande-valley-national-wildlife-refuge': 657,
  'usfws-mcfaddin-national-wildlife-refuge': 3175,
  'usfws-muleshoe-national-wildlife-refuge': 6,
  'usfws-neches-river-national-wildlife-refuge': 102,
  'usfws-san-bernard-national-wildlife-refuge': 4031,
  'usfws-texas-point-national-wildlife-refuge': 1800,
  'usfws-trinity-river-national-wildlife-refuge': 357,
  'nps-amistad-national-recreation-area': 504,
  'nps-big-thicket-national-preserve': 1625,
  'nps-lake-meredith-national-recreation-area': 3374,
  'nps-padre-island-national-seashore': 749,
};

/**
 * The Forest Service reports one figure for the National Forests & Grasslands in Texas (Angelina,
 * Davy Crockett, Sabine, Sam Houston, Caddo and LBJ), TPWD units on that land included.
 * Rita Blanca, McClellan Creek and Black Kettle belong to the Cibola National Forest and are not in it.
 */
export const USFS_TEXAS_HUNTING_VISITS = 37973;

export const inNfgt = (p: LandProps): boolean => p.agencies.includes('USFS') && p.status !== 'closed' && !/Cibola/i.test(p.manager);

export const RADIUS_MILES = 60;
const STATES = ['48', '40', '22', '35', '05']; // Texas, Oklahoma, Louisiana, New Mexico, Arkansas
const tractUrl = (st: string) => `https://www2.census.gov/geo/docs/reference/cenpop2020/tract/CenPop2020_Mean_TR${st}.txt`;

export interface Tract {
  pop: number;
  lon: number;
  lat: number;
}

export function parseTracts(csv: string): Tract[] {
  const lines = csv.replace(/^﻿/, '').trim().split(/\r?\n/);
  const head = lines[0].split(',');
  const iPop = head.indexOf('POPULATION');
  const iLat = head.indexOf('LATITUDE');
  const iLon = head.indexOf('LONGITUDE');
  if (iPop < 0 || iLat < 0 || iLon < 0) throw new Error(`Unexpected census tract header: ${lines[0]}`);
  return lines.slice(1).map((l) => {
    const c = l.split(',');
    return { pop: Number(c[iPop]), lat: Number(c[iLat]), lon: Number(c[iLon]) };
  });
}

/** Miles from a point to a bounding box (0 inside it). */
export function milesToBox(lon: number, lat: number, b: readonly number[]): number {
  const dx = lon < b[0] ? b[0] - lon : lon > b[2] ? lon - b[2] : 0;
  const dy = lat < b[1] ? b[1] - lat : lat > b[3] ? lat - b[3] : 0;
  const midLat = (Math.max(b[1], Math.min(lat, b[3])) * Math.PI) / 180;
  return Math.hypot(dx * 69.17 * Math.cos(midLat), dy * 69.05);
}

/** Miles between two bounding boxes (0 when they overlap). */
export function boxGap(a: readonly number[], b: readonly number[]): number {
  const dx = Math.max(0, b[0] - a[2], a[0] - b[2]);
  const dy = Math.max(0, b[1] - a[3], a[1] - b[3]);
  const midLat = (((a[1] + a[3] + b[1] + b[3]) / 4) * Math.PI) / 180;
  return Math.hypot(dx * 69.17 * Math.cos(midLat), dy * 69.05);
}

/** Open to anyone with the right permit, without a draw (the land that takes walk-in hunters). */
export function walkIn(p: LandProps): boolean {
  if (p.status === 'closed') return false;
  return p.status !== 'limited' || !p.drawn?.length;
}

/** Acres a hunter can use: the Corps open-to-hunting figure where the outline includes the lake. */
export const huntableAcres = (p: LandProps): number => p.huntAcres ?? p.acres ?? 0;

/** Percentile rank (0–100) of each value among all values. */
function percentiles(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  return values.map((v) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return Math.round((lo / Math.max(1, sorted.length - 1)) * 100);
  });
}

export function computePressure(lands: LandFeature[], tracts: Tract[], drawn: DrawnHuntsFile | null): Map<string, Pressure> {
  const out = new Map<string, Pressure>();
  const get = (id: string) => {
    let p = out.get(id);
    if (!p) out.set(id, (p = {}));
    return p;
  };

  // 1. Reported hunting visits.
  const nfgt = lands.filter((l) => inNfgt(l.properties));
  const nfgtAcres = nfgt.reduce((s, l) => s + huntableAcres(l.properties), 0);
  for (const l of lands) {
    const p = l.properties;
    const visits = HUNTING_VISITS[p.id];
    if (visits !== undefined && p.acres) get(p.id).visits = { count: visits, acres: p.acres, year: VISITS_REPORT.year, scope: 'unit' };
  }
  for (const l of nfgt) {
    get(l.properties.id).visits = { count: USFS_TEXAS_HUNTING_VISITS, acres: Math.round(nfgtAcres), year: VISITS_REPORT.year, scope: 'usfs-texas' };
  }

  // 2. Drawn hunts, latest season. An area shared by several lands is counted once, on all of them.
  if (drawn) {
    const landsPerArea = new Map<string, LandFeature[]>();
    for (const l of lands) for (const c of l.properties.drawn ?? []) landsPerArea.set(c, [...(landsPerArea.get(c) ?? []), l]);
    for (const l of lands) {
      const codes = l.properties.drawn ?? [];
      const seasons = codes.map((c) => drawn.areas[c]?.history?.[0]).filter((s) => s !== undefined);
      if (!seasons.length) continue;
      const season = seasons.map((s) => s.season).sort().at(-1)!;
      const latest = seasons.filter((s) => s.season === season);
      const hunters = latest.reduce((s, x) => s + x.hunters, 0);
      const hunts = latest.reduce((s, x) => s + x.hunts, 0);
      if (!hunters || !hunts) continue;
      // Acres only when the land is the whole of each area (otherwise hunters and acres do not line up).
      const own = codes.every((c) => (landsPerArea.get(c)?.length ?? 0) === 1);
      const acres = huntableAcres(l.properties);
      get(l.properties.id).drawn = { season, hunters, hunts, acres: own && acres ? acres : undefined };
    }
  }

  // 3. Local demand for walk-in land.
  const open = lands.filter((l) => walkIn(l.properties));
  const withAcres = open.filter((l) => huntableAcres(l.properties) > 0);
  const rows: { id: string; people: number; acres: number }[] = [];
  for (const l of open) {
    const b = l.properties.bbox;
    let people = 0;
    for (const t of tracts) if (milesToBox(t.lon, t.lat, b) <= RADIUS_MILES) people += t.pop;
    let acres = 0;
    for (const o of withAcres) if (boxGap(o.properties.bbox, b) <= RADIUS_MILES) acres += huntableAcres(o.properties);
    if (acres > 0) rows.push({ id: l.properties.id, people, acres });
  }
  const ranks = percentiles(rows.map((r) => r.people / r.acres));
  rows.forEach((r, i) => {
    get(r.id).demand = {
      people: Math.round(r.people / 1000) * 1000,
      acres: Math.round(r.acres / 100) * 100,
      perAcre: Math.round((r.people / r.acres) * 10) / 10,
      rank: ranks[i],
    };
  });
  return out;
}

export async function loadPressure(lands: LandFeature[], drawn: DrawnHuntsFile | null): Promise<number> {
  log('Hunting pressure: census tracts, federal visits, drawn hunts');
  const tracts: Tract[] = [];
  for (const st of STATES) tracts.push(...parseTracts(await fetchText(tractUrl(st))));
  log(`  ${tracts.length} census tracts, ${tracts.reduce((s, t) => s + t.pop, 0).toLocaleString('en-US')} people`);
  const pressure = computePressure(lands, tracts, drawn);
  for (const l of lands) {
    const p = pressure.get(l.properties.id);
    if (p) l.properties.pressure = p;
    if (p?.demand) l.properties.pressureLevel = demandStep(p.demand.rank);
  }
  return pressure.size;
}
