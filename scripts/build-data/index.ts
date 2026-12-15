/**
 * Build the static data used by the web app.
 *
 *   npm run data            # fetch (with on-disk cache in .cache/) and write public/data
 *   npm run data -- --refresh   # ignore the cache
 *   npm run data:offline    # rebuild from the cache only
 */
import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { Category, DataMeta, LandCollection, LandFeature, ReservoirInfo } from '../../src/types.ts';
import { acresOf, bboxOf, labelPoint, PolygonIndex, roundGeom, toPolygonal, type Polygonal } from './geo.ts';
import { CDL_YEAR, loadCrops } from './sources/crops.ts';
import { loadDrawnHunts } from './sources/drawn.ts';
import { loadFederal } from './sources/federal.ts';
import {
  loadBoatRamps,
  loadCounties,
  loadCwd,
  loadEcoregions,
  loadReservoirs,
  loadTaxa,
  loadTexasOutline,
  loadZones,
} from './sources/overlays.ts';
import { loadMvum } from './sources/mvum.ts';
import { loadPressure, VISITS_REPORT } from './sources/pressure.ts';
import { loadTides } from './sources/tides.ts';
import { loadTpwd } from './sources/tpwd.ts';
import { CORPS_LAKES, loadCorps, SWF_GUIDE_URL } from './sources/usace.ts';
import { landMeans } from './means.ts';
import { log, uniq, writeJson } from './util.ts';

const CATEGORY_ORDER: Category[] = ['wma', 'phl', 'state-park', 'dove', 'corps', 'forest', 'refuge', 'nps', 'blm', 'military'];

interface Indexed {
  land: LandFeature;
  geom: Polygonal;
  bbox: number[];
  area: number;
}

function indexPolys(lands: LandFeature[]): Indexed[] {
  return lands
    .filter((l) => l.geometry.type !== 'Point')
    .map((l) => {
      const geom = l.geometry as Polygonal;
      return { land: l, geom, bbox: turf.bbox(geom), area: turf.area(geom) };
    });
}

function overlaps(geom: Polygonal, others: Indexed[]): { hit: Indexed; area: number }[] {
  const bb = turf.bbox(geom);
  const out: { hit: Indexed; area: number }[] = [];
  for (const o of others) {
    if (o.bbox[0] > bb[2] || o.bbox[2] < bb[0] || o.bbox[1] > bb[3] || o.bbox[3] < bb[1]) continue;
    try {
      const inter = turf.intersect(turf.featureCollection([turf.feature(geom), turf.feature(o.geom)]));
      if (inter) out.push({ hit: o, area: turf.area(inter) });
    } catch (err) {
      log(`  ! intersect failed (${o.land.properties.name}): ${String(err).slice(0, 80)}`);
    }
  }
  return out;
}

function subtract(geom: Polygonal, holes: Polygonal[]): Polygonal {
  let cur: Polygonal | null = geom;
  for (const h of holes) {
    if (!cur) break;
    try {
      const d = turf.difference(turf.featureCollection([turf.feature(cur), turf.feature(h)]));
      cur = d ? toPolygonal(d.geometry) : null;
    } catch (err) {
      log(`  ! difference failed: ${String(err).slice(0, 80)}`);
    }
  }
  return cur ?? geom;
}

function refreshGeometryProps(l: LandFeature) {
  if (l.geometry.type === 'Point') return;
  const g = l.geometry as Polygonal;
  l.properties.acres = Math.round(acresOf(g));
  l.properties.center = labelPoint(g);
  l.properties.bbox = bboxOf(g);
}

/**
 * Federal units that TPWD runs as APH units (e.g. Sam Houston NF, Caddo NG,
 * Caddo Lake NWR) are merged into the TPWD unit. National forests that contain
 * TPWD WMAs are cut so the remaining outline is the license-only general forest.
 */
function reconcile(tpwd: LandFeature[], federal: LandFeature[]): LandFeature[] {
  const tpwdIdx = indexPolys(tpwd.filter((l) => l.properties.status !== 'unknown'));
  const kept: LandFeature[] = [];
  for (const f of federal) {
    if (f.geometry.type === 'Point' || !['USFS', 'USFWS'].includes(f.properties.agencies[0])) {
      kept.push(f);
      continue;
    }
    const geom = f.geometry as Polygonal;
    const area = turf.area(geom);
    const hits = overlaps(geom, tpwdIdx).filter((h) => h.area > 0.02 * Math.min(area, h.hit.area));
    const covered = hits.reduce((s, h) => s + h.area, 0) / area;
    if (covered >= 0.75) {
      log(`  merged ${f.properties.name} into ${hits.map((h) => h.hit.land.properties.name).join(', ')}`);
      for (const h of hits) {
        const p = h.hit.land.properties;
        const agency = f.properties.agencies[0];
        if (!p.agencies.includes(agency)) p.agencies.push(agency);
        for (const link of f.properties.links) if (!p.links.some((x) => x.url === link.url)) p.links.push(link);
        p.phone ??= f.properties.phone;
        p.notes = [...(p.notes ?? []), `Federal land: ${f.properties.name} (${f.properties.manager}).`];
        if (agency === 'USFS' && f.properties.weapons) p.notes.push(f.properties.weapons.replace(/^General forest: /, 'National forest rules: '));
      }
      continue;
    }
    if (f.properties.agencies[0] === 'USFS' && hits.length) {
      f.geometry = roundGeom(subtract(geom, hits.map((h) => h.hit.geom)));
      refreshGeometryProps(f);
      log(`  cut ${hits.map((h) => h.hit.land.properties.name).join(', ')} out of ${f.properties.name}`);
    }
    kept.push(f);
  }
  return kept;
}

/** Corps lakes whose hunting TPWD administers inherit the TPWD unit's game list. */
function linkCorpsToTpwd(corps: LandFeature[], tpwd: LandFeature[]) {
  for (const lake of CORPS_LAKES) {
    if (!lake.tpwd) continue;
    const c = corps.find((f) => f.properties.name === lake.name);
    const t = tpwd.find((f) => f.properties.name.toLowerCase().includes(lake.tpwd!.toLowerCase()));
    if (!c || !t) continue;
    if (!c.properties.species.length) {
      c.properties.species = [...t.properties.species];
      c.properties.speciesSource = `TPWD map booklet for ${t.properties.name}`;
    } else {
      c.properties.species = uniq([...c.properties.species, ...t.properties.species]);
    }
    c.properties.notes = (c.properties.notes ?? []).map((n) => n.replace(/^TPWD unit on this project: .*$/, `TPWD unit on this project: ${t.properties.name} (shown separately with its own rules).`));
    if (!t.properties.links.some((l) => l.url === SWF_GUIDE_URL)) {
      t.properties.links.push({ label: 'USACE Fort Worth District 2026-27 Hunting Guide (PDF)', url: SWF_GUIDE_URL });
    }
  }
}

function assignRegions(lands: LandFeature[], counties: PolygonIndex, ecoregions: PolygonIndex) {
  for (const l of lands) {
    if (l.geometry.type === 'Point') {
      const pt = l.geometry.coordinates as [number, number];
      const c = counties.nameAt(pt);
      l.properties.counties = c ? [c] : [];
      const e = ecoregions.nameAt(pt);
      l.properties.ecoregions = e ? [e] : [];
    } else {
      l.properties.counties = counties.namesFor(l.geometry);
      l.properties.ecoregions = ecoregions.namesFor(l.geometry);
    }
  }
}

function sortLands(lands: LandFeature[]) {
  lands.sort(
    (a, b) =>
      CATEGORY_ORDER.indexOf(a.properties.category) - CATEGORY_ORDER.indexOf(b.properties.category) ||
      a.properties.name.localeCompare(b.properties.name),
  );
}

/** Arrays the app always reads (LandProps marks them required), so they stay even when empty. */
const REQUIRED_ARRAYS = new Set(['species', 'access', 'counties', 'agencies', 'links']);

function stripEmpty(l: LandFeature) {
  const p = l.properties as unknown as Record<string, unknown>;
  for (const k of Object.keys(p)) {
    const v = p[k];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0 && !REQUIRED_ARRAYS.has(k))) {
      delete p[k];
    }
  }
}

/** Run an optional source; on failure log it and carry on with the fallback. */
async function safe<T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    log(`  ! ${label} failed: ${String(err).slice(0, 200)}`);
    return fallback;
  }
}

async function main() {
  const t0 = Date.now();
  const retrieved = new Date().toISOString().slice(0, 10);

  const texas = await loadTexasOutline();
  const [counties, ecoregions] = [await loadCounties(), await loadEcoregions()];
  const tpwd = await loadTpwd();
  const corps = await loadCorps(texas);
  const federal = await loadFederal();

  log('Reconciling overlapping lands');
  const keptFederal = reconcile(tpwd.lands, federal);
  linkCorpsToTpwd(corps, tpwd.lands);

  const lands: LandFeature[] = [...tpwd.lands, ...corps, ...keptFederal];
  // Drawn hunts update the lands they belong to and add lands for the rest.
  const drawn = await safe('TPWD drawn hunts', () => loadDrawnHunts(lands), null);
  if (drawn) lands.push(...drawn.newLands);
  const ids = new Set<string>();
  for (const l of lands) {
    if (ids.has(l.properties.id)) throw new Error(`Duplicate land id ${l.properties.id}`);
    ids.add(l.properties.id);
  }

  log('Assigning counties and ecoregions');
  const countyIndex = new PolygonIndex(counties.join, (p) => p.CNTY_NM);
  const ecoIndex = new PolygonIndex(ecoregions.join, (p) => p.Name);
  assignRegions(lands, countyIndex, ecoIndex);
  sortLands(lands);

  log('Working out legal methods');
  for (const l of lands) {
    const areas = (l.properties.drawn ?? []).map((c) => drawn?.file.areas[c]).filter((a) => a !== undefined);
    const means = landMeans(l.properties, areas);
    if (means.length) l.properties.means = means;
  }
  const pressureCount = await safe('Hunting pressure', () => loadPressure(lands, drawn?.file ?? null), 0);
  lands.forEach(stripEmpty);

  const landCollection: LandCollection = { type: 'FeatureCollection', features: lands };
  await writeJson('lands.geojson', landCollection);

  // Unit details are only needed when zoomed in; keep them in their own file.
  const details: FeatureCollection = { type: 'FeatureCollection', features: tpwd.details as Feature<Geometry>[] };
  await writeJson('details.geojson', details);

  if (drawn) await writeJson('drawn-hunts.json', drawn.file);
  const crops = await safe('USDA crops', () => loadCrops(lands), null);
  if (crops && Object.keys(crops.lands).length) await writeJson('crops.json', crops);
  const tides = await safe('NOAA tides', () => loadTides(lands), null);
  if (tides && Object.keys(tides.lands).length) await writeJson('tides.json', tides);

  await writeJson('overlays/counties.geojson', counties.display);
  await writeJson('overlays/ecoregions.geojson', ecoregions.display);
  const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };
  await writeJson('overlays/zones.geojson', await safe('zones', loadZones, empty));
  await writeJson('overlays/boat-ramps.geojson', await safe('boat ramps', loadBoatRamps, empty as FeatureCollection<any>));
  const cwd = await safe('CWD', loadCwd, empty as FeatureCollection<any>);
  await writeJson('overlays/cwd.geojson', cwd);
  const mvum = await safe('USFS MVUM', () => loadMvum(texas), empty as FeatureCollection<any>);
  await writeJson('overlays/mvum.geojson', mvum);

  const slugs = uniq(lands.map((l) => l.properties.reservoir).filter(Boolean) as string[]).sort();
  const centers = new Map<string, [number, number]>();
  for (const l of lands) if (l.properties.reservoir && !centers.has(l.properties.reservoir)) centers.set(l.properties.reservoir, l.properties.center);
  const reservoirs: ReservoirInfo[] = await loadReservoirs(slugs, centers);
  await writeJson('reservoirs.json', Object.fromEntries(reservoirs.map((r) => [r.slug, r])));
  await writeJson('taxa.json', await safe('iNaturalist taxa', loadTaxa, {}));

  const counts: Record<string, number> = { total: lands.length, details: tpwd.details.length, cwd: cwd.features.length, mvum: mvum.features.length };
  if (drawn) {
    counts.drawnAreas = drawn.counts.areas;
    counts.drawnHunts = drawn.counts.hunts;
  }
  if (pressureCount) counts.pressure = pressureCount;
  for (const l of lands) {
    counts[`category:${l.properties.category}`] = (counts[`category:${l.properties.category}`] ?? 0) + 1;
    counts[`status:${l.properties.status}`] = (counts[`status:${l.properties.status}`] ?? 0) + 1;
  }
  const meta: DataMeta = {
    generated: new Date().toISOString(),
    season: '2026-27',
    counts,
    sources: [
      { name: 'TPWD Public Hunt Locator (APH units, dove leases, unit details)', url: 'https://tpwd.texas.gov/arcgis/rest/services/Wildlife/TPWD_PublicHuntLocatorMap/MapServer', retrieved },
      { name: 'TPWD 2026-27 Public Hunting Lands Map Booklet (legal game, OSR, means & methods)', url: 'https://tpwd.texas.gov/huntwild/hunt/public/annual_public_hunting/', retrieved },
      { name: 'TPWD Public Hunt Drawings 2026-27 (hunt areas, dates, permits, fees, last year\'s applications and success)', url: 'https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/hunt-areas.phtml', retrieved },
      { name: 'TPWD drawn-hunt harvest data, 2020-21 to 2025-26', url: 'https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/statistics/', retrieved },
      { name: 'TPWD WMA boundaries, hunting zones, counties, ecoregions, boat ramps, CWD detections', url: 'https://services1.arcgis.com/1mtXwieMId59thmg/arcgis/rest/services', retrieved },
      { name: 'USACE Fort Worth District 2026-27 Public Hunting Guide', url: SWF_GUIDE_URL, retrieved, notes: 'Lake rules transcribed by hand.' },
      { name: 'USGS PAD-US 4.1 Fee Managers (USACE, USFS, NPS, BLM, DOD, state park and state forest boundaries)', url: 'https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview', retrieved },
      { name: 'USACE Tulsa District site boundaries (Lake Texoma)', url: 'https://services8.arcgis.com/GvI5dZtQIoT0Fznq/arcgis/rest/services/SiteAreaFee/FeatureServer', retrieved },
      { name: 'USFWS Interest boundaries (national wildlife refuges)', url: 'https://services.arcgis.com/QVENGdaPbd4LUkLV/arcgis/rest/services/FWSInterest_Simplified_Authoritative/FeatureServer', retrieved },
      { name: '50 CFR 32.62 — refuge hunting regulations for Texas', url: 'https://www.ecfr.gov/current/title-50/chapter-I/subchapter-C/part-32/section-32.62', retrieved },
      { name: 'USFS Motor Vehicle Use Maps (roads and trails open to motor vehicles, by season)', url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer', retrieved },
      { name: 'USFS National Forests & Grasslands in Texas — hunting', url: 'https://www.fs.usda.gov/r08/texas/recreation/explore-forest/hunting-nfgt', retrieved },
      { name: 'National Park Service hunting pages (Big Thicket, Amistad, Lake Meredith)', url: 'https://www.nps.gov/', retrieved },
      { name: `USDA NASS Cropland Data Layer ${CDL_YEAR} (CropScape), crops in a box reaching 2 miles past each land`, url: 'https://nassgeodata.gmu.edu/CropScape/', retrieved },
      { name: 'NOAA CO-OPS tide stations within 10 miles of each land (predictions and water levels load live)', url: 'https://tidesandcurrents.noaa.gov/', retrieved },
      { name: 'Water Data for Texas (TWDB) reservoir levels', url: 'https://www.waterdatafortexas.org/reservoirs/statewide', retrieved, notes: 'Snapshot at build time.' },
      { name: `${VISITS_REPORT.name}: hunting visits by federal unit`, url: VISITS_REPORT.url, retrieved, notes: 'Transcribed by hand; the Corps reports no hunting counts for Texas lakes.' },
      { name: 'U.S. Census 2020 population-weighted tract centers (Texas and neighboring states)', url: 'https://www.census.gov/geographies/reference-files/time-series/geo/centers-population.html', retrieved },
      { name: 'U.S. Census TIGERweb (Texas outline)', url: 'https://tigerweb.geo.census.gov/', retrieved },
      { name: 'iNaturalist taxa', url: 'https://www.inaturalist.org/', retrieved },
    ],
  };
  await writeJson('meta.json', meta);
  log(`Done in ${((Date.now() - t0) / 1000).toFixed(0)}s:`, JSON.stringify(counts));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
