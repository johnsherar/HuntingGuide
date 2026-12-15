/**
 * Crops around each land from the USDA NASS Cropland Data Layer (CropScape).
 *
 * GetCDLStat clips the 30 m crop map to a box (CONUS Albers meters) and
 * returns acres by class. The service has no CORS headers, so the numbers are
 * computed here, once per land, for a box 2 miles larger than the land.
 */
import type { CropsFile, LandFeature } from '../../../src/types.ts';
import { toConusAlbers } from '../geo.ts';
import { fetchText, log } from '../util.ts';

const CDL = 'https://nassgeodata.gmu.edu/axis2/services/CDLService/GetCDLStat';
export const CDL_YEAR = 2025;
export const BUFFER_MILES = 2;
/** Lands wider than this (degrees) are skipped: a box around a whole national forest says little. */
const MAX_SPAN = 0.6;

/** Cropland classes of the CDL legend (fallow, pasture, forest, water and the like are not crops). */
export function isCropClass(value: number): boolean {
  return (value >= 1 && value <= 60) || (value >= 66 && value <= 80) || (value >= 204 && value <= 254);
}

/** "Dbl Crop WinWht/Sorghum" → "Double crop: winter wheat/sorghum". */
export function cropName(category: string): string {
  const c = category.trim();
  const dbl = /^Dbl Crop\s+(.+)$/i.exec(c);
  if (dbl) {
    const crops = dbl[1]
      .replace(/WinWht/g, 'winter wheat')
      .replace(/\bWht\b/g, 'wheat')
      .toLowerCase();
    return `Double crop: ${crops}`;
  }
  return c
    .replace(/^Misc Vegs & Fruits$/, 'Vegetables & fruits')
    .replace(/^Other Hay\/Non Alfalfa$/, 'Hay (not alfalfa)')
    .replace(/^Pop or Orn Corn$/, 'Popcorn & ornamental corn');
}

export interface CdlRow {
  value: number;
  category: string;
  acreage: number;
}

/** The service's JSON has bare keys ({success:true, rows:[{value:1, ...}]}); quote the known ones. */
export function parseCdlJson(text: string): CdlRow[] {
  const quoted = text.replace(/([{,]\s*)(success|totalCount|fileName|rows|value|count|category|color|acreage)\s*:/g, '$1"$2":');
  const data = JSON.parse(quoted) as { success?: boolean; rows?: { value: number; category: string; acreage: number }[] };
  if (!data.success || !Array.isArray(data.rows)) throw new Error('CDL statistics request failed');
  return data.rows
    .filter((r) => Number.isFinite(r.value) && Number.isFinite(r.acreage))
    .map((r) => ({ value: r.value, category: String(r.category), acreage: r.acreage }));
}

/** The box (EPSG:5070 meters) around a lon/lat bbox grown by `miles` on every side. */
export function albersBox(bbox: [number, number, number, number], miles: number): [number, number, number, number] {
  const km = miles * 1.609344;
  const midLat = (bbox[1] + bbox[3]) / 2;
  const dLat = km / 111.2;
  const dLon = km / (111.2 * Math.cos((midLat * Math.PI) / 180));
  const corners: [number, number][] = [
    [bbox[0] - dLon, bbox[1] - dLat],
    [bbox[2] + dLon, bbox[1] - dLat],
    [bbox[2] + dLon, bbox[3] + dLat],
    [bbox[0] - dLon, bbox[3] + dLat],
  ];
  const xy = corners.map(toConusAlbers);
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v)) as [number, number, number, number];
}

async function cdlStats(box: [number, number, number, number]): Promise<CdlRow[]> {
  const url = `${CDL}?year=${CDL_YEAR}&bbox=${box.join(',')}&format=json`;
  for (let attempt = 0; attempt < 2; attempt++) {
    // The result file is temporary on their side: if it is gone, ask for a new one.
    const xml = await fetchText(url, { cache: attempt === 0, throttleMs: 300 });
    const result = /<returnURL>([^<]+)<\/returnURL>/.exec(xml)?.[1];
    if (!result || !/^https:\/\/nassgeodata\.gmu\.edu\//.test(result)) throw new Error(`No result file for ${url}: ${xml.slice(0, 160)}`);
    try {
      return parseCdlJson(await fetchText(result, { throttleMs: 300, retries: 1 }));
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }
  return [];
}

export function eligible(l: LandFeature): boolean {
  const p = l.properties;
  if (p.locationWithheld) return false;
  const [w, s, e, n] = p.bbox;
  return e - w <= MAX_SPAN && n - s <= MAX_SPAN;
}

/** Crops listed for each land: classes of at least MIN_ACRES, largest first, at most MAX_CROPS. */
const MIN_ACRES = 10;
const MAX_CROPS = 20;

/** Crop acres in a box reaching 2 miles past each land (the land included), largest first. */
export async function loadCrops(lands: LandFeature[]): Promise<CropsFile> {
  const todo = lands.filter(eligible);
  log(`USDA Cropland Data Layer ${CDL_YEAR}: ${todo.length} lands`);
  const out: CropsFile = { year: CDL_YEAR, bufferMiles: BUFFER_MILES, lands: {} };
  let done = 0;
  let failed = 0;
  const queue = [...todo];
  const worker = async () => {
    for (let l = queue.shift(); l; l = queue.shift()) {
      try {
        const rows = await cdlStats(albersBox(l.properties.bbox, BUFFER_MILES));
        const total = rows.reduce((s, r) => s + r.acreage, 0);
        const crops = rows.filter((r) => isCropClass(r.value));
        const cropAcres = crops.reduce((s, r) => s + r.acreage, 0);
        out.lands[l.properties.id] = {
          boxAcres: Math.round(total),
          cropAcres: Math.round(cropAcres),
          top: crops
            .filter((r) => r.acreage >= MIN_ACRES)
            .sort((a, b) => b.acreage - a.acreage)
            .slice(0, MAX_CROPS)
            .map((r) => [cropName(r.category), Math.round(r.acreage)] as [string, number]),
        };
      } catch (err) {
        failed++;
        log(`  ! crops for ${l.properties.name}: ${String(err).slice(0, 140)}`);
      }
      if (++done % 25 === 0) log(`  ${done}/${todo.length}`);
    }
  };
  // Two requests at a time: each clip takes the service a few seconds.
  await Promise.all([worker(), worker()]);
  // Workers finish in any order; list lands in a stable order so rebuilds give the same file.
  out.lands = Object.fromEntries(todo.flatMap((l) => (out.lands[l.properties.id] ? [[l.properties.id, out.lands[l.properties.id]]] : [])));
  log(`  crops for ${Object.keys(out.lands).length} lands (${failed} failed)`);
  return out;
}
