/**
 * Reference layers: counties, ecoregions, hunting zones, boat ramps, CWD
 * detections, the Texas outline, reservoir levels and iNaturalist taxa.
 */
import type { Feature, FeatureCollection, Geometry, Point } from 'geojson';
import type { ReservoirInfo } from '../../../src/types.ts';
import { arcgisQuery, SERVICES, tpwdHostedLayer } from '../arcgis.ts';
import { mergePolygons, round, roundGeom, simplifyGeom, toPolygonal, type Polygonal } from '../geo.ts';
import { fetchJson, fetchText, log, sleep } from '../util.ts';

type Attrs = Record<string, any>;

export async function loadTexasOutline(): Promise<Polygonal | null> {
  const feats = await arcgisQuery<Attrs>(SERVICES.tigerStates, {
    where: "STUSAB='TX'",
    outFields: 'NAME',
    maxAllowableOffset: 0.001,
    geometryPrecision: 4,
  });
  return mergePolygons(feats.map((f) => toPolygonal(f.geometry)));
}

export interface NamedPolys {
  /** Detailed polygons for spatial joins. */
  join: Feature<Geometry, Attrs>[];
  /** Simplified collection for display. */
  display: FeatureCollection;
}

function displayCollection(
  feats: Feature<Geometry, Attrs>[],
  props: (p: Attrs) => Attrs,
  tolerance: number,
  precision = 4,
): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: feats
      .filter((f) => f.geometry)
      .map((f) => ({
        type: 'Feature',
        geometry: roundGeom(simplifyGeom(f.geometry, tolerance), precision),
        properties: props(f.properties ?? {}),
      })),
  };
}

export async function loadCounties(): Promise<NamedPolys> {
  log('Overlays: counties');
  const join = await arcgisQuery<Attrs>(tpwdHostedLayer('TXCounties_labeled'), {
    outFields: 'CNTY_NM,FIPS',
    maxAllowableOffset: 0.0005,
  });
  return {
    join,
    display: displayCollection(join, (p) => ({ name: p.CNTY_NM, fips: p.FIPS }), 0.002),
  };
}

export async function loadEcoregions(): Promise<NamedPolys> {
  log('Overlays: ecoregions');
  const join = await arcgisQuery<Attrs>(tpwdHostedLayer('GouldEcoRegions'), {
    outFields: 'Name',
    maxAllowableOffset: 0.001,
  });
  return { join, display: displayCollection(join, (p) => ({ name: p.Name }), 0.004) };
}

/** Dove, duck, goose and sandhill crane zones in one collection. */
export async function loadZones(): Promise<FeatureCollection> {
  log('Overlays: hunting zones');
  const specs: [string, string, (p: Attrs) => string][] = [
    ['dove', 'Texas_Dove_Zones', (p) => `${p.DoveZone ?? p.Zones} Zone`],
    ['duck', 'Duck_Zones', (p) => p.Label ?? `${p.Zone} Duck Zone`],
    ['goose', 'Goose_Zones', (p) => `${p.Zone} Goose Zone`],
    ['crane', 'Sandhill_Crane_Zones', (p) => (Number(p.Closed) ? 'Closed to crane hunting' : `Crane Zone ${p.Zone}`)],
  ];
  const features: Feature[] = [];
  for (const [type, svc, label] of specs) {
    const feats = await arcgisQuery<Attrs>(tpwdHostedLayer(svc), { maxAllowableOffset: 0.002 });
    for (const f of feats) {
      if (!f.geometry) continue;
      features.push({
        type: 'Feature',
        geometry: roundGeom(simplifyGeom(f.geometry, 0.003), 4),
        properties: { type, zone: label(f.properties).replace(/\s+/g, ' ').trim() },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export async function loadBoatRamps(): Promise<FeatureCollection<Point>> {
  log('Overlays: boat ramps');
  const feats = await arcgisQuery<Attrs>(tpwdHostedLayer('BoatRamps_Public'), {
    outFields: 'TPWAID,AccessType,AccessTypeDescription',
    batchSize: 250,
  });
  return {
    type: 'FeatureCollection',
    features: feats
      .filter((f) => f.geometry?.type === 'Point')
      .map((f) => ({
        type: 'Feature',
        geometry: roundGeom(f.geometry as Point, 5),
        properties: { name: String(f.properties.AccessTypeDescription ?? '').trim(), water: f.properties.AccessType },
      })),
  };
}

export async function loadCwd(): Promise<FeatureCollection<Point>> {
  log('Overlays: CWD detections');
  const feats = await arcgisQuery<Attrs>(tpwdHostedLayer('CWD_Positive_Locations_Non_Breeder_Public_View'), {
    outFields: 'SY_1,CY_1,DeerSpec_1,Sources_1,CountyHa_1,CWDZ_Reg_1',
  });
  return {
    type: 'FeatureCollection',
    features: feats
      .filter((f) => f.geometry?.type === 'Point')
      .map((f) => ({
        type: 'Feature',
        geometry: roundGeom(f.geometry as Point, 3),
        properties: {
          season: f.properties.SY_1 ?? String(f.properties.CY_1 ?? ''),
          year: Number(f.properties.CY_1) || undefined,
          species: f.properties.DeerSpec_1,
          source: f.properties.Sources_1,
          county: f.properties.CountyHa_1,
          zone: String(f.properties.CWDZ_Reg_1 ?? '').trim() || undefined,
        },
      })),
  };
}

// ---------------------------------------------------------------- reservoirs
const TWDB = 'https://www.waterdatafortexas.org/reservoirs';

export async function loadReservoirs(slugs: string[], fallbackCenters: Map<string, [number, number]>): Promise<ReservoirInfo[]> {
  log(`Reservoirs: ${slugs.length} lakes from Water Data for Texas`);
  const inst = await fetchJson<FeatureCollection<Point, Attrs>>(`${TWDB}/api/instantaneous`, { maxAgeMs: 6 * 3600_000 }).catch(() => null);
  const byslug = new Map((inst?.features ?? []).map((f) => [f.properties.lake_url_name as string, f]));
  const out: ReservoirInfo[] = [];
  for (const slug of slugs) {
    const live = byslug.get(slug);
    let csv = '';
    try {
      csv = await fetchText(`${TWDB}/individual/${slug}-30day.csv`, { maxAgeMs: 6 * 3600_000, throttleMs: 300 });
    } catch (err) {
      log(`  ! ${slug}: ${String(err)}`);
    }
    const rows = csv
      .split(/\r?\n/)
      .filter((l) => /^\d{4}-\d{2}-\d{2},/.test(l))
      .map((l) => l.split(','));
    const last = rows.at(-1);
    const first = rows[0];
    const pct = (r?: string[]) => (r && r[5] !== '' ? Number(r[5]) : undefined);
    const center = live?.geometry?.coordinates ?? fallbackCenters.get(slug);
    if (!center) continue;
    const name = live?.properties.lake_full_name ?? slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    out.push({
      slug,
      name,
      lon: round(center[0], 4),
      lat: round(center[1], 4),
      level: last ? Number(last[1]) || undefined : live?.properties.water_level,
      conservationPool: live?.properties.conservation_pool_elevation ?? undefined,
      percentFull: pct(last),
      percentChange30d: pct(last) !== undefined && pct(first) !== undefined ? round(pct(last)! - pct(first)!, 1) : undefined,
      timestamp: last?.[0] ?? live?.properties.timestamp,
    });
    await sleep(50);
  }
  return out;
}

// ---------------------------------------------------------------- iNaturalist taxa
/** Scientific names behind each species group's "recent sightings" query. */
export const INAT_TAXA: Record<string, string[]> = {
  deer: ['Odocoileus virginianus', 'Odocoileus hemionus'],
  turkey: ['Meleagris gallopavo'],
  hog: ['Sus scrofa'],
  dove: ['Zenaida macroura', 'Zenaida asiatica', 'Streptopelia decaocto'],
  waterfowl: ['Anatidae'],
  upland: ['Colinus virginianus', 'Callipepla squamata', 'Phasianus colchicus'],
  small: ['Sciurus niger', 'Sciurus carolinensis', 'Sylvilagus floridanus', 'Lepus californicus'],
  migratory: ['Scolopax minor', 'Gallinago delicata', 'Antigone canadensis'],
  javelina: ['Pecari tajacu|Dicotyles tajacu'],
  pronghorn: ['Antilocapra americana'],
  exotic: ['Ammotragus lervia', 'Boselaphus tragocamelus', 'Axis axis'],
  alligator: ['Alligator mississippiensis'],
  predator: ['Canis latrans', 'Procyon lotor', 'Lynx rufus'],
};

export async function loadTaxa(): Promise<Record<string, { id: number; name: string; common?: string }[]>> {
  log('iNaturalist: resolving taxon ids');
  const out: Record<string, { id: number; name: string; common?: string }[]> = {};
  for (const [group, names] of Object.entries(INAT_TAXA)) {
    out[group] = [];
    for (const alternatives of names) {
      let found = false;
      for (const name of alternatives.split('|')) {
        try {
          const res = await fetchJson<{ results: Attrs[] }>(
            `https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(name)}&per_page=10`,
            { throttleMs: 1100 },
          );
          // Synonyms resolve to the accepted taxon, so also accept a matching synonym.
          const hit =
            res.results.find((t) => String(t.name).toLowerCase() === name.toLowerCase()) ??
            res.results.find((t) => String(t.matched_term ?? '').toLowerCase() === name.toLowerCase());
          if (hit) {
            out[group].push({ id: hit.id, name: hit.name, common: hit.preferred_common_name });
            found = true;
            break;
          }
        } catch (err) {
          log(`  ! iNaturalist lookup failed for ${name}: ${String(err)}`);
        }
      }
      if (!found) log(`  ! no iNaturalist match for ${alternatives}`);
    }
  }
  return out;
}
