/**
 * Texas Parks & Wildlife Department sources:
 *  - Public Hunt Locator map service (2026-27 Annual Public Hunting units, dove &
 *    small game leases, and the details inside each unit)
 *  - Map booklet PDFs (legal game, OSR, means & methods) — see mapbook.ts
 *  - WMA boundaries (to add WMAs that are not part of the APH program)
 */
import * as turf from '@turf/turf';
import type { Feature, Geometry, Point } from 'geojson';
import type { AccessType, Agency, Category, DetailProps, LandFeature, LinkRef } from '../../../src/types.ts';
import { arcgisQuery, SERVICES, tpwdHostedLayer } from '../arcgis.ts';
import { acresOf, bboxOf, labelPoint, mergePolygons, PolygonIndex, roundGeom, toPolygonal, type Polygonal } from '../geo.ts';
import { loadMapbook, type MapbookInfo } from '../mapbook.ts';
import { SPECIES_LABELS } from '../../../src/types.ts';
import { log, slugify } from '../util.ts';

const LOC = SERVICES.tpwdLocator;
export const APH_URL = 'https://tpwd.texas.gov/huntwild/hunt/public/annual_public_hunting/';
export const DRAWN_URL = 'https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/';
export const WMA_URL = 'https://tpwd.texas.gov/huntwild/hunt/wma/find_a_wma/';
const SOURCE = 'TPWD Public Hunt Locator, 2026-27';

/** Agencies that own the land under a TPWD-administered unit. */
const AGENCY_HINTS: [RegExp, Agency][] = [
  [/Sam Houston National Forest|Caddo National Grassland|Moore Plantation|Bannister|Alabama Creek/i, 'USFS'],
  [/\bNWR\b|National Wildlife Refuge/i, 'USFWS'],
  [/Ray Roberts|Granger|Somerville|Cooper|Pat Mayse|Angelina Neches|Dam B|San Angelo SP/i, 'USACE'],
  [/Twin Buttes/i, 'USBR'],
  [/Sabine River Authority|Bois d' ?Arc/i, 'RIVER'],
  [/Luminant/i, 'PRIVATE'],
];

/** Water Data for Texas reservoir slugs for units on or beside a reservoir. */
const RESERVOIR_HINTS: [RegExp, string][] = [
  [/Ray Roberts/i, 'ray-roberts'],
  [/Granger/i, 'granger'],
  [/Somerville/i, 'somerville'],
  [/Cooper/i, 'jim-chapman'],
  [/Pat Mayse/i, 'pat-mayse'],
  [/Twin Buttes/i, 'twin-buttes'],
  [/San Angelo SP/i, 'o-c-fisher'],
  [/Tawakoni/i, 'tawakoni'],
  [/Caddo Lake/i, 'caddo'],
  [/Toledo Bend/i, 'toledo-bend'],
  [/Lake Striker/i, 'striker'],
  [/Bois d' ?Arc/i, 'bois-darc'],
  [/Lake Colorado City/i, 'colorado-city'],
  [/Daughtrey/i, 'choke-canyon'],
  [/Angelina Neches|Dam B/i, 'b-a-steinhagen'],
  [/Abilene SP/i, 'abilene'],
];

const SKIP_WMAS = /Tyler Nature Center/i;

export const DETAIL_KINDS: Record<string, string> = {
  compartment: 'Hunting compartment',
  'no-hunt': 'No hunting',
  private: 'Private in-holding (no access)',
  sanctuary: 'Waterfowl sanctuary',
  wetland: 'Wetland / marsh hunt area',
  'dove-field': 'Dove field',
  'walk-in': 'Walk-in hunting',
  archery: 'Archery only',
  youth: 'Youth / restricted area',
  park: 'State park (no hunting)',
  other: 'Other area',
  info: 'Information / registration station',
  parking: 'Parking',
  access: 'Designated access point / entrance',
  camp: 'Camping',
  boat: 'Boat ramp / launch',
  hq: 'Headquarters / check station',
  blind: 'Blind',
  water: 'Water source',
  road: 'Road',
  trail: 'Trail',
  fence: 'Fence',
  levee: 'Levee / canal',
};

function areaKind(cls: string): string | null {
  const c = cls.trim();
  if (/^No Hunt|No Public Access|No Hunting/i.test(c)) return 'no-hunt';
  if (/Private In-?holding/i.test(c)) return 'private';
  if (/Sanctuary/i.test(c)) return 'sanctuary';
  if (/Wetland|Marsh|Waterfowl Hunt/i.test(c)) return 'wetland';
  if (/Dove/i.test(c)) return 'dove-field';
  if (/^Walk-in/i.test(c)) return 'walk-in';
  if (/Archery/i.test(c)) return 'archery';
  if (/Youth/i.test(c)) return 'youth';
  if (/State Park Boundary/i.test(c)) return 'park';
  if (/Compartment|Pasture|Hunting Area/i.test(c)) return 'compartment';
  if (/^(Lake|Pond)$/i.test(c)) return null;
  if (/Equestrian|ATV|ORV/i.test(c)) return 'other';
  return null;
}

function pointKind(cls: string): string | null {
  const c = cls.trim();
  if (/Hunting Compartment Number/i.test(c)) return null;
  if (/Closed/i.test(c)) return null;
  if (/Headquarters|Check Station/i.test(c)) return 'hq';
  if (/Info|Registration/i.test(c)) return 'info';
  if (/Access Point|Entrance|Gate|Crossover|Queue/i.test(c)) return /Parking/i.test(c) ? 'parking' : 'access';
  if (/Parking|Trailhead/i.test(c)) return 'parking';
  if (/Camp/i.test(c)) return 'camp';
  if (/Boat|Canoe|Launch/i.test(c)) return 'boat';
  if (/Blind/i.test(c)) return 'blind';
  if (/Windmill|Well|Trough|Guzzler|Tank/i.test(c)) return 'water';
  return null;
}

function lineKind(cls: string): string | null {
  const c = cls.trim();
  if (/Transmission|Pipeline|Railroad/i.test(c)) return null;
  if (/Fence/i.test(c)) return 'fence';
  if (/Trail|Path/i.test(c)) return /ATV|ORV/i.test(c) ? 'road' : 'trail';
  if (/Road/i.test(c)) return 'road';
  if (/Levee|Canal/i.test(c)) return 'levee';
  return null;
}

const unitKey = (s: unknown) => String(s ?? '').trim().toUpperCase();

/** Choose the more specific of two unit numbers ("783" vs "783N" → "783N"). */
function pickUnit(a: string, b: string): string | undefined {
  if (!a) return b || undefined;
  if (!b) return a;
  if (a.startsWith(b)) return a;
  if (b.startsWith(a)) return b;
  return b;
}

function hrefFile(html: unknown): string | undefined {
  const m = String(html ?? '').match(/href=["']?([^"'\s>]+\.pdf)/i);
  return m ? m[1].replace(/^.*\//, '') : undefined;
}

function categorize(name: string, dove: boolean): Category {
  if (dove) return 'dove';
  if (/National Forest|National Grassland/i.test(name)) return 'forest';
  if (/\bNWR\b|National Wildlife Refuge/i.test(name)) return 'refuge';
  if (/\bWMA\b/i.test(name)) return 'wma';
  if (/\bPHL\b/i.test(name)) return 'phl';
  if (/\bSP\b|State Park/i.test(name)) return 'state-park';
  return 'phl';
}

function agenciesFor(name: string, dove: boolean): Agency[] {
  const out: Agency[] = ['TPWD'];
  if (dove) out.push('PRIVATE');
  for (const [re, a] of AGENCY_HINTS) if (re.test(name) && !out.includes(a)) out.push(a);
  return out;
}

const OWNER_PHRASE: Partial<Record<Agency, string>> = {
  USFS: 'U.S. Forest Service land',
  USFWS: 'U.S. Fish & Wildlife Service refuge land',
  USACE: 'U.S. Army Corps of Engineers land',
  USBR: 'Bureau of Reclamation land',
  RIVER: 'river authority / water district land',
  PRIVATE: 'private land leased by TPWD',
};

function managerLine(agencies: Agency[]): string {
  const owner = agencies.find((a) => a !== 'TPWD');
  return owner ? `TPWD Annual Public Hunting program on ${OWNER_PHRASE[owner]}` : 'Texas Parks & Wildlife Department';
}

function reservoirFor(name: string): string | undefined {
  return RESERVOIR_HINTS.find(([re]) => re.test(name))?.[1];
}

function prettyUnit(u: string): string {
  return u.replace(/_/g, '/');
}

function cleanName(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .replace(/\s*-\s*/g, ' – ')
    .replace(/Carricitos Uni$/, 'Carricitos Unit')
    .replace(/–\s*/g, '– ')
    .trim();
}

interface UnitSrc {
  name: string;
  unit?: string;
  geom: Polygonal | Point;
  approximate?: boolean;
  acres?: number;
  candidates: string[];
  dove: boolean;
  complex?: string;
}

const mapbookMemo = new Map<string, Promise<MapbookInfo | null>>();
function mapbookFor(candidates: string[]): Promise<MapbookInfo | null> {
  const key = candidates.filter(Boolean).join('|');
  if (!mapbookMemo.has(key)) mapbookMemo.set(key, loadMapbook(candidates));
  return mapbookMemo.get(key)!;
}

function buildPermitSummary(dove: boolean, info: MapbookInfo | null): string {
  const parts = ['Texas hunting license plus the TPWD Annual Public Hunting (APH) Permit.'];
  if (info?.osr) parts.push(`${info.osr.replace(/^OSR/, 'On-Site Registration (OSR)')}.`);
  else parts.push('Register on site (OSR) as posted.');
  if (dove) parts.push('Dove & small game lease: hunt only within the posted boundary.');
  if (info?.mentionsDrawn) parts.push('Some hunts here are by TPWD drawing only.');
  return parts.join(' ');
}

function landFromUnit(src: UnitSrc, info: MapbookInfo | null, usedIds: Set<string>): LandFeature {
  const name = cleanName(src.name);
  const agencies = agenciesFor(name, src.dove);
  const access: AccessType[] = ['aph'];
  if (info?.mentionsDrawn) access.push('draw');
  let id = src.dove ? `tpwd-dove-${slugify(src.unit ?? name)}` : `tpwd-${slugify(src.unit ?? name)}`;
  if (usedIds.has(id)) id = `${id}-${slugify(name)}`;
  usedIds.add(id);

  const notes: string[] = [];
  if (info?.archeryOnly.length) {
    notes.push(`Archery only for: ${info.archeryOnly.map((s) => SPECIES_LABELS[s]).join(', ')}.`);
  }
  if (src.complex) notes.push(`Part of the ${src.complex}; the map booklet covers every lease in the complex.`);
  if (info?.specialRegs) notes.push(info.specialRegs.length > 600 ? `${info.specialRegs.slice(0, 597)}…` : info.specialRegs);
  if (info && info.species.length) {
    notes.push('Species listed are APH legal game from the map booklet. TPWD drawn hunts may add species or dates.');
  }
  if (!info) notes.push('Map booklet not found for this unit; check the TPWD Public Hunting Lands Map Booklet.');

  const links: LinkRef[] = [];
  if (info?.url) links.push({ label: '2026-27 map booklet page (PDF)', url: info.url });
  links.push({ label: 'TPWD Annual Public Hunting program', url: APH_URL });
  if (info?.mentionsDrawn || !src.dove) links.push({ label: 'TPWD Public Hunt Drawings', url: DRAWN_URL });

  const geom = src.geom;
  const center = labelPoint(geom);
  const acres = src.acres && src.acres > 0 ? src.acres : geom.type === 'Point' ? undefined : Math.round(acresOf(geom));
  return {
    type: 'Feature',
    geometry: geom,
    properties: {
      id,
      name,
      category: categorize(name, src.dove),
      agencies,
      manager: managerLine(agencies),
      status: 'open',
      access,
      permitSummary: buildPermitSummary(src.dove, info),
      species: info?.species ?? [],
      speciesSource: info?.species.length ? `TPWD ${info.season ?? '2026-27'} map booklet` : undefined,
      legalGame: info?.legalGame.length ? info.legalGame : undefined,
      weapons: info?.means,
      notes,
      acres,
      counties: [],
      center,
      bbox: bboxOf(geom),
      unit: src.unit ? prettyUnit(src.unit) : undefined,
      osr: info?.osr,
      links,
      reservoir: reservoirFor(name),
      source: SOURCE,
      approximate: src.approximate || undefined,
    },
  };
}

type Attrs = Record<string, any>;

function hasCoords(g: Geometry): boolean {
  switch (g.type) {
    case 'Point':
      return g.coordinates.length >= 2 && g.coordinates.every(Number.isFinite);
    case 'LineString':
      return g.coordinates.length >= 2;
    case 'MultiLineString':
      return g.coordinates.some((l) => l.length >= 2);
    case 'Polygon':
      return g.coordinates.length > 0;
    case 'MultiPolygon':
      return g.coordinates.length > 0;
    default:
      return false;
  }
}

export interface TpwdResult {
  lands: LandFeature[];
  details: Feature<Geometry, DetailProps>[];
}

export async function loadTpwd(): Promise<TpwdResult> {
  log('TPWD: public hunt locator');
  const [points, polys, dovePts, dovePolys] = await Promise.all([
    arcgisQuery<Attrs>(`${LOC}/1`),
    arcgisQuery<Attrs>(`${LOC}/9`, { maxAllowableOffset: 0.00003, batchSize: 50 }),
    arcgisQuery<Attrs>(`${LOC}/0`),
    arcgisQuery<Attrs>(`${LOC}/5`, { maxAllowableOffset: 0.00003, batchSize: 50 }),
  ]);

  // ---- APH units: property boundaries matched to the locator points ----
  const bySlug = (s: string) => slugify(s ?? '');
  // Some units have more than one property-boundary polygon (e.g. Lake Striker): dissolve by name.
  const boundaryGroups = new Map<string, Feature<Geometry, Attrs>[]>();
  for (const f of polys.filter((f) => f.properties.Class === 'Property Boundary')) {
    const key = bySlug(String(f.properties.Name || f.properties.Property || f.properties.LocName || ''));
    boundaryGroups.set(key, [...(boundaryGroups.get(key) ?? []), f]);
  }
  const boundaries = [...boundaryGroups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const withUnit = group.find((g) => unitKey(g.properties.Unit_Num)) ?? group[0];
    const geoms = group.map((g) => toPolygonal(g.geometry)).filter(Boolean) as Polygonal[];
    let merged: Polygonal | null = geoms[0];
    try {
      const u = turf.union(turf.featureCollection(geoms.map((g) => turf.feature(g))));
      merged = u ? toPolygonal(u.geometry) : merged;
    } catch {
      merged = mergePolygons(geoms);
    }
    return { ...withUnit, geometry: merged as Geometry };
  });
  const unmatchedPoints = new Set(points);
  const units: UnitSrc[] = [];
  for (const b of boundaries) {
    const p = b.properties;
    const name = String(p.Name || p.Property || p.LocName || '').trim();
    const bUnit = unitKey(p.Unit_Num);
    const slug = bySlug(name);
    let match = points.find((pt) => bySlug(pt.properties.Name) === slug || bySlug(pt.properties.LoName) === slug);
    if (!match && bUnit) {
      const sameUnit = points.filter((pt) => unitKey(pt.properties.Unit_Num) === bUnit);
      if (sameUnit.length === 1) match = sameUnit[0];
    }
    if (!match) {
      match = points.find((pt) => {
        const a = bySlug(pt.properties.Name);
        return a.length > 6 && (slug.startsWith(a) || a.startsWith(slug));
      });
    }
    if (match) unmatchedPoints.delete(match);
    const geom = toPolygonal(b.geometry);
    if (!geom) continue;
    // Prefer the locator's short name when the boundary name strings several areas together.
    const lo = String(match?.properties.LoName ?? '').trim();
    const display = lo && name.includes('/') && name.startsWith(lo) && lo.length < name.length ? lo : name;
    units.push({
      name: display || match?.properties.Name,
      unit: pickUnit(bUnit, match ? unitKey(match.properties.Unit_Num) : ''),
      geom: roundGeom(geom),
      acres: Number(match?.properties.DeedAcres) || Number(p.Acres) || undefined,
      candidates: [match?.properties.MAPBOOK_PG, hrefFile(p.KMLDescrip), bUnit ? `${bUnit}.pdf` : ''],
      dove: false,
    });
  }
  for (const pt of unmatchedPoints) {
    const p = pt.properties;
    if (pt.geometry?.type !== 'Point') continue;
    const inside = units.find(
      (u) => u.geom.type !== 'Point' && turf.booleanPointInPolygon(turf.point((pt.geometry as Point).coordinates), turf.feature(u.geom)),
    );
    if (inside) {
      log(`  unit ${p.Unit_Num} (${p.Name}) lies inside ${inside.name}; not listed separately`);
      continue;
    }
    units.push({
      name: p.Name,
      unit: unitKey(p.Unit_Num),
      geom: roundGeom(pt.geometry as Point),
      approximate: true,
      acres: Number(p.DeedAcres) || undefined,
      candidates: [p.MAPBOOK_PG, `${unitKey(p.Unit_Num)}.pdf`],
      dove: false,
    });
  }

  // ---- Dove & small game leases ----
  const leasePolys = dovePolys.filter((f) => f.properties.Class === 'Property Boundary');
  const leasePtByNum = new Map(dovePts.map((f) => [unitKey(f.properties.LEASE_NUM ?? f.properties.Unit_Num), f]));
  const seenLeases = new Set<string>();
  for (const f of leasePolys) {
    const p = f.properties;
    const num = unitKey(p.LEASE_NUM ?? p.Unit_Num);
    const pt = leasePtByNum.get(num);
    const geom = toPolygonal(f.geometry);
    if (!geom) continue;
    seenLeases.add(num);
    const complex = String(p.COMPLEX || pt?.properties.COMPLEX || '').trim() || undefined;
    units.push({
      name: String(p.LEASE_NAME || p.Name || pt?.properties.LEASE_NAME || `Lease ${num}`).trim(),
      unit: num,
      geom: roundGeom(geom),
      acres: Number(p.ACRES) || Number(pt?.properties.ACREAGE) || undefined,
      candidates: [pt?.properties.MapbookLnk, p.MAPBOOK_PG, hrefFile(p.KMLDESCRIP), `${num}.pdf`],
      dove: true,
      complex,
    });
  }
  for (const [num, pt] of leasePtByNum) {
    if (seenLeases.has(num) || pt.geometry?.type !== 'Point') continue;
    const p = pt.properties;
    units.push({
      name: String(p.LEASE_NAME || p.Name).trim(),
      unit: num,
      geom: roundGeom(pt.geometry as Point),
      approximate: true,
      acres: Number(p.ACREAGE) || undefined,
      candidates: [p.MapbookLnk, `${num}.pdf`],
      dove: true,
      complex: String(p.COMPLEX || '').trim() || undefined,
    });
  }

  log(`TPWD: ${units.length} APH units and leases; reading map booklets`);
  const usedIds = new Set<string>();
  const lands: LandFeature[] = [];
  let parsed = 0;
  for (const u of units) {
    const info = await mapbookFor(u.candidates.filter(Boolean) as string[]);
    if (info?.species.length) parsed++;
    lands.push(landFromUnit(u, info, usedIds));
  }
  log(`TPWD: legal game parsed for ${parsed}/${units.length} units`);

  // ---- WMAs that are not in the APH program ----
  const wmas = await arcgisQuery<Attrs>(tpwdHostedLayer('WMA_Boundaries_4PublicDistribution'), {
    maxAllowableOffset: 0.00005,
  });
  const aphPolys = lands
    .filter((l) => l.geometry.type !== 'Point')
    .map((l) => ({ geom: l.geometry as Polygonal, bbox: turf.bbox(l.geometry) }));
  let addedWmas = 0;
  for (const w of wmas) {
    const name = String(w.properties.LoName ?? '').replace(/\s+/g, ' ').trim();
    if (!name || SKIP_WMAS.test(name)) continue;
    const geom = toPolygonal(w.geometry);
    if (!geom) continue;
    const area = turf.area(geom);
    const bb = turf.bbox(geom);
    let covered = 0;
    for (const a of aphPolys) {
      if (a.bbox[0] > bb[2] || a.bbox[2] < bb[0] || a.bbox[1] > bb[3] || a.bbox[3] < bb[1]) continue;
      try {
        const inter = turf.intersect(turf.featureCollection([turf.feature(geom), turf.feature(a.geom)]));
        if (inter) covered += turf.area(inter);
      } catch {
        covered += 0;
      }
    }
    if (covered / area > 0.25) continue;
    let rest: Polygonal = geom;
    let partial = false;
    if (covered / area > 0.005) {
      // Part of this WMA is an APH unit: keep only the remainder here.
      for (const a of aphPolys) {
        if (a.bbox[0] > bb[2] || a.bbox[2] < bb[0] || a.bbox[1] > bb[3] || a.bbox[3] < bb[1]) continue;
        try {
          const d = turf.difference(turf.featureCollection([turf.feature(rest), turf.feature(a.geom)]));
          if (d) rest = toPolygonal(d.geometry) ?? rest;
        } catch {
          /* keep the full outline */
        }
      }
      partial = true;
    }
    const g = roundGeom(rest);
    const baseName = /\bWMA\b/.test(name) ? name : `${name} WMA`;
    const fullName = partial ? `${baseName} (outside the APH unit)` : baseName;
    const id = `tpwd-wma-${slugify(baseName.replace(/\bWMA\b/, ''))}`;
    if (usedIds.has(id)) continue;
    usedIds.add(id);
    addedWmas++;
    lands.push({
      type: 'Feature',
      geometry: g,
      properties: {
        id,
        name: cleanName(fullName),
        category: 'wma',
        agencies: ['TPWD'],
        manager: 'Texas Parks & Wildlife Department',
        status: 'unknown',
        access: ['draw'],
        permitSummary:
          'Not part of the 2026-27 Annual Public Hunting program. Many WMAs host TPWD drawn hunts (apply through the Public Hunting Drawing System); some are closed to hunting or to the public.',
        species: [],
        notes: [
          ...(partial ? ['Part of this WMA is open under the APH program and is listed separately; this outline is the rest of the WMA.'] : []),
          'Check the TPWD drawn-hunt catalog or contact the area before you go.',
        ],
        acres: Math.round(acresOf(g)),
        counties: [],
        center: labelPoint(g),
        bbox: bboxOf(g),
        links: [
          { label: 'TPWD Public Hunt Drawings', url: DRAWN_URL },
          { label: 'Find a WMA (TPWD)', url: WMA_URL },
        ],
        reservoir: reservoirFor(name),
        source: 'TPWD WMA boundaries',
      },
    });
  }
  log(`TPWD: added ${addedWmas} WMAs outside the APH program`);

  const details = await loadDetails(lands, polys, dovePolys);
  return { lands, details };
}

/** Compartments, no-hunt zones, parking, access points, roads and more inside units. */
async function loadDetails(
  lands: LandFeature[],
  polys: Feature<Geometry, Attrs>[],
  dovePolys: Feature<Geometry, Attrs>[],
): Promise<Feature<Geometry, DetailProps>[]> {
  log('TPWD: unit details');
  const [pts, lines, dovePts, doveLines] = await Promise.all([
    arcgisQuery<Attrs>(`${LOC}/7`),
    arcgisQuery<Attrs>(`${LOC}/8`, { maxAllowableOffset: 0.00002 }),
    arcgisQuery<Attrs>(`${LOC}/3`),
    arcgisQuery<Attrs>(`${LOC}/10`, { maxAllowableOffset: 0.00002 }),
  ]);

  const polyLands = lands.filter((l) => l.geometry.type !== 'Point' && l.properties.id.startsWith('tpwd'));
  const index = new PolygonIndex(
    polyLands.map((l) => ({ type: 'Feature', geometry: l.geometry, properties: { id: l.properties.id } })),
    (p) => p.id,
  );
  const byUnit = new Map<string, string>();
  for (const l of lands) {
    const u = l.properties.unit?.replace(/\//g, '_').toUpperCase();
    if (!u) continue;
    const key = l.properties.category === 'dove' ? `D${u}` : u;
    if (!byUnit.has(key)) byUnit.set(key, l.properties.id);
    const base = u.replace(/[A-Z]+$/, '');
    if (!byUnit.has(key.replace(u, base))) byUnit.set(key.replace(u, base), l.properties.id);
  }

  const out: Feature<Geometry, DetailProps>[] = [];
  const add = (f: Feature<Geometry, Attrs>, kind: string | null, group: DetailProps['group'], unit: unknown, dove: boolean) => {
    if (!kind || !f.geometry) return;
    const geom = roundGeom(f.geometry);
    if (!hasCoords(geom)) return;
    let probe: [number, number] | undefined;
    if (geom.type === 'Point') probe = [geom.coordinates[0], geom.coordinates[1]];
    else if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') probe = labelPoint(geom);
    else if (geom.type === 'LineString') probe = geom.coordinates[Math.floor(geom.coordinates.length / 2)] as [number, number];
    else if (geom.type === 'MultiLineString') {
      const l = geom.coordinates[0];
      probe = l[Math.floor(l.length / 2)] as [number, number];
    }
    const u = unitKey(unit);
    const valid = probe && Number.isFinite(probe[0]) && Number.isFinite(probe[1]);
    const landId = (valid && index.nameAt(probe!)) || byUnit.get(dove ? `D${u}` : u) || undefined;
    const p = f.properties;
    const rawName = String(p.Compartment ?? p.Name ?? p.FeaturNam ?? p.FeatureNam ?? '').trim();
    const cls = String(p.Class ?? '').trim();
    const name = rawName && rawName !== cls && !/^\s*$/.test(rawName) && rawName.length < 60 ? rawName : undefined;
    out.push({ type: 'Feature', geometry: geom, properties: { kind, group, landId, name, label: cls } });
  };

  for (const f of polys) {
    if (f.properties.Class === 'Property Boundary') continue;
    add(f, areaKind(String(f.properties.Class ?? '')), 'area', f.properties.Unit_Num ?? f.properties.PH_UnitNum, false);
  }
  for (const f of dovePolys) {
    if (f.properties.Class === 'Property Boundary') continue;
    add(f, areaKind(String(f.properties.Class ?? '')), 'area', f.properties.LEASE_NUM ?? f.properties.Unit_Num, true);
  }
  for (const f of pts) add(f, pointKind(String(f.properties.Class ?? '')), 'facility', f.properties.Unit_Num ?? f.properties.PH_UnitNum, false);
  for (const f of dovePts) add(f, pointKind(String(f.properties.Class ?? '')), 'facility', f.properties.LEASE_NUM ?? f.properties.Unit_Num, true);
  for (const f of lines) add(f, lineKind(String(f.properties.Class ?? '')), 'route', f.properties.Unit_Num ?? f.properties.PH_UnitNum, false);
  for (const f of doveLines) add(f, lineKind(String(f.properties.Class ?? '')), 'route', f.properties.LEASE_NUM ?? f.properties.Unit_Num, true);

  log(`TPWD: ${out.length} detail features (${out.filter((d) => !d.properties.landId).length} without a unit)`);
  return out;
}
