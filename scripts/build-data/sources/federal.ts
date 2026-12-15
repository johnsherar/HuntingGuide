/**
 * Federal lands other than the Corps of Engineers: national forests and
 * grasslands (USFS), national wildlife refuges (USFWS), National Park Service
 * units, Bureau of Land Management and military installations.
 *
 * Boundaries come from PAD-US 4.1 (USGS) and, for refuges, the USFWS
 * "FWS Interest" authoritative service (which also covers refuge land that sits
 * on Corps of Engineers property, such as Hagerman NWR).
 */
import type { AccessType, Agency, Category, HuntStatus, LandFeature, LegalGameEntry, LinkRef, Species } from '../../../src/types.ts';
import { SPECIES_LABELS } from '../../../src/types.ts';
import * as turf from '@turf/turf';
import { arcgisQuery, SERVICES } from '../arcgis.ts';
import { acresOf, bboxIntersects, bboxOf, labelPoint, mergePolygons, roundGeom, TEXAS_BBOX, toPolygonal, type Polygonal } from '../geo.ts';
import { EAST_TX_ALL_GAME, sortSpecies } from '../species.ts';
import { log, slugify } from '../util.ts';

const FWS_INTEREST =
  'https://services.arcgis.com/QVENGdaPbd4LUkLV/arcgis/rest/services/FWSInterest_Simplified_Authoritative/FeatureServer/0';
const NFGT_URL = 'https://www.fs.usda.gov/r08/texas/recreation/explore-forest/hunting-nfgt';
const CIBOLA_URL = 'https://www.fs.usda.gov/r03/cibola';
const CFR_URL = 'https://www.ecfr.gov/current/title-50/chapter-I/subchapter-C/part-32/section-32.62';
const OUTDOOR_ANNUAL = 'https://tpwd.texas.gov/regulations/outdoor-annual/hunting/';

export interface FederalEntry {
  /** Matches the source record (PAD-US Unit_Nm or FWS ORGNAME). */
  match: RegExp;
  name: string;
  category: Category;
  agency: Agency;
  manager: string;
  status: HuntStatus;
  access: AccessType[];
  species: Species[];
  archeryOnly?: Species[];
  speciesSource?: string;
  permit: string;
  weapons?: string;
  legalGame?: LegalGameEntry[];
  notes?: string[];
  phone?: string;
  links: LinkRef[];
  reservoir?: string;
}

// ---------------------------------------------------------------- USFS
const USFS_GENERAL_DEER: LegalGameEntry[] = [
  { label: 'Deer – archery', text: 'Oct. 3 – Nov. 6, 2026' },
  { label: 'Deer – youth only', text: 'Oct. 30 – Nov. 1, 2026 and Jan. 4–17, 2027' },
  { label: 'Deer – general', text: 'Nov. 7, 2026 – Jan. 3, 2027 (no antlerless deer in the general forest)' },
  { label: 'Deer – muzzleloader', text: 'Jan. 4–17, 2027' },
  { label: 'Other game', text: 'Seasons and bag limits follow the Texas Outdoor Annual for the county.' },
];
const USFS_GENERAL_RULES =
  'General forest: buckshot allowed (not in WMAs); no rimfire during deer gun seasons; no baiting; target shooting allowed only outside WMAs.';
const USFS_LINKS: LinkRef[] = [
  { label: 'Hunting in the National Forests & Grasslands in Texas (USFS)', url: NFGT_URL },
  { label: 'Texas Outdoor Annual', url: OUTDOOR_ANNUAL },
];

const eastForest = (name: string, wma: string): FederalEntry => ({
  match: new RegExp(`^${name}$`, 'i'),
  name,
  category: 'forest',
  agency: 'USFS',
  manager: 'U.S. Forest Service, National Forests & Grasslands in Texas',
  status: 'open',
  access: ['license'],
  species: EAST_TX_ALL_GAME,
  speciesSource: 'Texas Outdoor Annual (county regulations)',
  permit: `General forest: Texas hunting license only. ${wma} inside this forest requires the APH permit and is shown separately.`,
  weapons: USFS_GENERAL_RULES,
  legalGame: USFS_GENERAL_DEER,
  notes: ['The outline excludes the TPWD WMA inside the forest and is a patchwork with private land; check boundaries and posted signs.'],
  phone: '(936) 639-8501',
  links: USFS_LINKS,
});

export const FORESTS: FederalEntry[] = [
  eastForest('Angelina National Forest', 'Bannister WMA'),
  eastForest('Davy Crockett National Forest', 'Alabama Creek WMA'),
  eastForest('Sabine National Forest', 'Moore Plantation WMA'),
  {
    ...eastForest('Sam Houston National Forest', 'The whole forest'),
    access: ['aph'],
    permit: 'The entire forest is a TPWD WMA: Texas hunting license plus the APH permit.',
  },
  {
    ...eastForest('Caddo National Grassland', 'Caddo WMA'),
    access: ['aph'],
    permit: 'Hunted as the TPWD Caddo National Grassland WMA: Texas hunting license plus the APH permit.',
  },
  {
    match: /^Lyndon B\. Johnson National Grassland$/i,
    name: 'Lyndon B. Johnson National Grassland',
    category: 'forest',
    agency: 'USFS',
    manager: 'U.S. Forest Service, National Forests & Grasslands in Texas',
    status: 'open',
    access: ['license'],
    species: EAST_TX_ALL_GAME,
    speciesSource: 'Texas Outdoor Annual (Wise County)',
    permit: 'Texas hunting license only (the LBJ Grassland is not a WMA).',
    weapons: USFS_GENERAL_RULES,
    legalGame: USFS_GENERAL_DEER,
    notes: ['National grassland units are scattered among private land; hunt only on posted federal tracts.'],
    phone: '(936) 639-8501',
    links: USFS_LINKS,
  },
  {
    match: /^Rita Blanca National Grassland$/i,
    name: 'Rita Blanca National Grassland',
    category: 'forest',
    agency: 'USFS',
    manager: 'U.S. Forest Service, Cibola National Forest & National Grasslands',
    status: 'open',
    access: ['license'],
    species: ['deer', 'upland', 'dove', 'waterfowl', 'small', 'predator'],
    speciesSource: 'Texas Outdoor Annual (Dallam County)',
    permit: 'Texas hunting license; hunting follows state regulations.',
    notes: ['Grassland tracts are intermixed with private land; respect posted boundaries.'],
    links: [
      { label: 'Cibola National Forest & National Grasslands', url: CIBOLA_URL },
      { label: 'Texas Outdoor Annual', url: OUTDOOR_ANNUAL },
    ],
  },
  ...(['McClellan Creek National Grassland', 'Black Kettle National Grassland'] as const).map(
    (name): FederalEntry => ({
      match: new RegExp(`^${name}$`, 'i'),
      name: name === 'Black Kettle National Grassland' ? 'Black Kettle National Grassland (Texas tracts)' : name,
      category: 'forest',
      agency: 'USFS',
      manager: 'U.S. Forest Service, Cibola National Forest & National Grasslands',
      status: 'unknown',
      access: ['license'],
      species: [],
      permit:
        'National grasslands are generally open to hunting under state regulations, outside developed recreation areas. Verify current rules with the Cibola National Forest.',
      links: [{ label: 'Cibola National Forest & National Grasslands', url: CIBOLA_URL }],
    }),
  ),
];

// ---------------------------------------------------------------- USFWS
const REFUGE_COMMON =
  'Refuge-specific rules apply (50 CFR 32.62 and the refuge hunt brochure). Most refuge hunts need a refuge permit or signed brochure; big-game hunts are usually by drawing.';

const refuge = (
  match: RegExp,
  name: string,
  slug: string,
  status: HuntStatus,
  access: AccessType[],
  species: Species[],
  permit: string,
  extra: Partial<FederalEntry> = {},
): FederalEntry => ({
  match,
  name,
  category: 'refuge',
  agency: 'USFWS',
  manager: 'U.S. Fish & Wildlife Service',
  status,
  access,
  species,
  speciesSource: 'Refuge hunting regulations (50 CFR 32.62)',
  permit,
  notes: status === 'closed' ? [] : [REFUGE_COMMON],
  links: [
    { label: `${name} (USFWS)`, url: `https://www.fws.gov/refuge/${slug}` },
    ...(status === 'closed' ? [] : [{ label: 'Texas refuge hunting regulations (50 CFR 32.62)', url: CFR_URL }]),
  ],
  ...extra,
});

export const REFUGES: FederalEntry[] = [
  refuge(/^ARANSAS NATIONAL/i, 'Aransas National Wildlife Refuge', 'aransas', 'limited', ['draw', 'aph'], ['waterfowl', 'deer', 'hog'],
    'White-tailed deer and feral hog hunts by refuge drawing. Waterfowl on the Matagorda Island unit is hunted through TPWD’s Matagorda Island WMA (APH permit).'),
  refuge(/^BALCONES CANYONLANDS/i, 'Balcones Canyonlands National Wildlife Refuge', 'balcones-canyonlands', 'limited', ['draw', 'permit'],
    ['dove', 'turkey', 'deer', 'hog', 'exotic'],
    'Dove, turkey and white-tailed deer hunts under refuge permits and drawings; feral hogs and exotics may be taken incidentally on deer hunts.'),
  refuge(/^BIG BOGGY/i, 'Big Boggy National Wildlife Refuge', 'big-boggy', 'open', ['permit'], ['waterfowl'],
    'Ducks, geese and coots in the designated waterfowl hunt area.'),
  refuge(/^BRAZORIA/i, 'Brazoria National Wildlife Refuge', 'brazoria', 'open', ['permit'], ['waterfowl', 'dove'],
    'Waterfowl, doves and pigeons in designated hunt areas.'),
  refuge(/^BUFFALO LAKE/i, 'Buffalo Lake National Wildlife Refuge', 'buffalo-lake', 'open', ['permit', 'draw'], ['dove', 'upland', 'deer', 'hog'],
    'Dove hunting with a refuge permit; pheasant and quail; white-tailed and mule deer and feral hog under refuge rules.'),
  refuge(/^CADDO LAKE/i, 'Caddo Lake National Wildlife Refuge', 'caddo-lake', 'open', ['aph', 'permit'], ['small', 'deer', 'hog'],
    'Squirrel, white-tailed deer and feral hog under refuge rules; much of the refuge is also hunted as a TPWD APH unit.', { reservoir: 'caddo' }),
  refuge(/^HAGERMAN NATIONAL WILDLIFE/i, 'Hagerman National Wildlife Refuge', 'hagerman', 'open', ['permit', 'draw'],
    ['dove', 'small', 'deer', 'hog', 'turkey'],
    'Dove, squirrel and rabbit under refuge rules; white-tailed deer, feral hog and turkey hunts by limited permit.', { reservoir: 'texoma' }),
  refuge(/^(ANAHUAC|JOCELYN NUNGARAY)/i, 'Jocelyn Nungaray National Wildlife Refuge (formerly Anahuac)', 'jocelyn-nungaray', 'open', ['permit'],
    ['waterfowl', 'dove'], 'Waterfowl and doves in designated hunt areas.'),
  refuge(/^LAGUNA ATASCOSA/i, 'Laguna Atascosa National Wildlife Refuge', 'laguna-atascosa', 'open', ['permit', 'draw'],
    ['dove', 'deer', 'hog', 'exotic', 'alligator'],
    'Dove hunting in designated areas; white-tailed deer, feral hog, nilgai, other exotics and alligator by refuge permit or drawing.'),
  refuge(/^LOWER RIO GRANDE VALLEY/i, 'Lower Rio Grande Valley National Wildlife Refuge', 'lower-rio-grande-valley', 'open', ['permit', 'draw'],
    ['dove', 'turkey', 'deer', 'hog', 'javelina', 'exotic'],
    'Doves and turkey; white-tailed deer, feral hog, nilgai, javelina and exotics by refuge permit or drawing. Some tracts are hunted as TPWD APH units.'),
  refuge(/^MCFADDIN/i, 'McFaddin National Wildlife Refuge', 'mcfaddin', 'open', ['permit'], ['waterfowl'], 'Waterfowl in designated hunt areas.'),
  refuge(/^MULESHOE/i, 'Muleshoe National Wildlife Refuge', 'muleshoe', 'open', ['permit', 'draw'], ['dove', 'upland', 'deer', 'hog'],
    'Doves and quail; white-tailed and mule deer and feral hog under refuge rules.'),
  refuge(/^NECHES RIVER/i, 'Neches River National Wildlife Refuge', 'neches-river', 'open', ['permit'],
    ['waterfowl', 'small', 'predator', 'deer', 'hog'],
    'Ducks; squirrel, rabbit, raccoon, beaver and coyote; white-tailed deer and feral hog under refuge rules.'),
  // Not /^SAN BERNARD/: that also matches San Bernardino NWR in Arizona, which is in the same FWS region.
  refuge(/^SAN BERNARD NATIONAL/i, 'San Bernard National Wildlife Refuge', 'san-bernard', 'open', ['permit'], ['waterfowl'], 'Waterfowl in designated hunt areas.'),
  refuge(/^TEXAS POINT/i, 'Texas Point National Wildlife Refuge', 'texas-point', 'open', ['permit'], ['waterfowl'], 'Waterfowl in designated hunt areas.'),
  refuge(/^TRINITY RIVER NATIONAL/i, 'Trinity River National Wildlife Refuge', 'trinity-river', 'open', ['permit', 'draw'],
    ['waterfowl', 'small', 'deer'],
    'Ducks at Champion Lake with a refuge permit; squirrel and white-tailed deer hunts through TPWD’s public hunt drawing.'),
  refuge(/^ATTWATER PRAIRIE CHICKEN/i, 'Attwater Prairie Chicken National Wildlife Refuge', 'attwater-prairie-chicken', 'closed', [], [],
    'Closed to hunting.'),
  refuge(/^SANTA ANA/i, 'Santa Ana National Wildlife Refuge', 'santa-ana', 'closed', [], [], 'Closed to hunting.'),
];

/** FWS ORGNAME prefixes for the refuges above (used to query the FWS Interest service). */
const REFUGE_ORG_PREFIXES = [
  'ARANSAS', 'BALCONES CANYONLANDS', 'BIG BOGGY', 'BRAZORIA', 'BUFFALO LAKE', 'CADDO LAKE', 'HAGERMAN NATIONAL WILDLIFE',
  'ANAHUAC', 'JOCELYN', 'LAGUNA ATASCOSA', 'LOWER RIO GRANDE', 'MCFADDIN', 'MULESHOE', 'NECHES RIVER', 'SAN BERNARD',
  'TEXAS POINT', 'TRINITY RIVER NATIONAL', 'ATTWATER', 'SANTA ANA',
];

// ---------------------------------------------------------------- NPS, BLM, DOD
export const OTHER_FEDERAL: FederalEntry[] = [
  {
    match: /^Big Thicket National Preserve$/i,
    name: 'Big Thicket National Preserve',
    category: 'nps',
    agency: 'NPS',
    manager: 'National Park Service',
    status: 'open',
    access: ['permit'],
    species: ['deer', 'hog', 'small', 'waterfowl'],
    speciesSource: 'NPS Big Thicket hunting page (2026-27)',
    permit:
      'Free NPS hunting permit, first-come at the visitor center from Sept. 1; one of 14 hunt areas per hunter. Several areas fill by December.',
    legalGame: [
      { label: 'Season', text: 'Generally Oct. 1 – Feb. 28 within Texas seasons; harvest report due by April 1.' },
      { label: 'Game', text: 'White-tailed deer, feral hogs, squirrels, rabbits and waterfowl in designated hunt areas.' },
    ],
    notes: ['As of Dec. 12, 2026 many hunt areas are full (Beaumont, Big Sandy Creek, Jack Gore Baygall and others); Beech Creek, Lake Bayou, Lance Rosier and Neches Bottom still had space.'],
    phone: '(409) 951-6700',
    links: [{ label: 'Big Thicket hunting (NPS)', url: 'https://www.nps.gov/bith/planyourvisit/hunting.htm' }],
  },
  {
    match: /^Amistad National Recreation Area$/i,
    name: 'Amistad National Recreation Area',
    category: 'nps',
    agency: 'NPS',
    manager: 'National Park Service',
    status: 'open',
    access: ['permit'],
    species: ['deer', 'javelina', 'turkey', 'small', 'exotic', 'hog', 'dove', 'upland', 'waterfowl'],
    archeryOnly: ['deer', 'javelina', 'turkey', 'exotic', 'hog'],
    speciesSource: 'NPS Amistad hunting page (2026-27)',
    permit: '$40 Amistad hunting permit (from Aug. 15, 2026) covers all five hunt areas for the season; Texas hunting license required.',
    weapons:
      'Bows only for white-tailed deer, javelina, turkey, feral hog and exotics (aoudad, mouflon, blackbuck, axis); shotguns with birdshot for dove, quail, ducks and rabbit. Rifles and handguns prohibited.',
    notes: ['Hunt Area 4 is reachable only by boat.', 'CWD has been found in Val Verde County deer in the past.'],
    phone: '(830) 775-7491',
    links: [{ label: 'Amistad hunting (NPS)', url: 'https://www.nps.gov/amis/planyourvisit/hunting.htm' }],
    reservoir: 'amistad',
  },
  {
    match: /^Lake Meredith National Recreation Area$/i,
    name: 'Lake Meredith National Recreation Area',
    category: 'nps',
    agency: 'NPS',
    manager: 'National Park Service',
    status: 'open',
    access: ['license'],
    species: ['deer', 'dove', 'waterfowl', 'turkey', 'upland', 'small', 'predator'],
    speciesSource: 'NPS Lake Meredith hunting program (2026-27)',
    permit: 'Texas hunting license; follow the park’s hunting brochure and map (designated areas only).',
    legalGame: [
      { label: 'White-tailed deer', text: 'Archery Oct. 3 – Nov. 6, 2026; general Nov. 7, 2026 – Jan. 3, 2027; youth Oct. 30 – Nov. 1 and Jan. 4–17.' },
      { label: 'Mule deer (bucks only)', text: 'Archery Oct. 3 – Nov. 20, 2026; general Nov. 21 – Dec. 6, 2026.' },
      { label: 'Dove', text: 'Sept. 1 – Nov. 8, 2026 and Dec. 18, 2026 – Jan. 7, 2027.' },
      { label: 'Turkey', text: 'Spring only: April 3 – May 16, 2027 (shotgun or archery).' },
      { label: 'Quail', text: 'Nov. 1, 2026 – Feb. 28, 2027.' },
      { label: 'Pheasant', text: 'Dec. 5, 2026 – Jan. 3, 2027.' },
      { label: 'Coyote and rabbit', text: 'Sept. 1, 2026 – Feb. 28, 2027, daytime only.' },
    ],
    notes: [
      'No baiting, no permanent stands, no target shooting. Feral hog hunting is prohibited in the park.',
      'No hunting at Alibates Flint Quarries National Monument.',
    ],
    phone: '(806) 857-3151',
    links: [{ label: 'Lake Meredith hunting (NPS)', url: 'https://www.nps.gov/lamr/planyourvisit/hunting.htm' }],
    reservoir: 'meredith',
  },
  {
    match: /^Padre Island National Seashore$/i,
    name: 'Padre Island National Seashore',
    category: 'nps',
    agency: 'NPS',
    manager: 'National Park Service',
    status: 'open',
    access: ['license'],
    species: ['waterfowl'],
    speciesSource: 'National Park Service',
    permit: 'Waterfowl hunting only, from boats on the Laguna Madre side under state and federal waterfowl rules. No hunting on land.',
    links: [{ label: 'Padre Island National Seashore (NPS)', url: 'https://www.nps.gov/pais/' }],
  },
  ...(
    [
      ['Big Bend National Park', 'bibe'],
      ['Guadalupe Mountains National Park', 'gumo'],
      ['Alibates Flint Quarries National Monument', 'alfl'],
    ] as const
  ).map(
    ([name, code]): FederalEntry => ({
      match: new RegExp(`^${name}$`, 'i'),
      name,
      category: 'nps',
      agency: 'NPS',
      manager: 'National Park Service',
      status: 'closed',
      access: [],
      species: [],
      permit: 'Hunting is prohibited in this park.',
      links: [{ label: `${name} (NPS)`, url: `https://www.nps.gov/${code}/` }],
    }),
  ),
  {
    match: /^Oklahoma Field Office$/i,
    name: 'Cross Bar Management Area (BLM)',
    category: 'blm',
    agency: 'BLM',
    manager: 'Bureau of Land Management, Oklahoma Field Office',
    status: 'limited',
    access: ['draw'],
    species: ['deer', 'hog'],
    archeryOnly: ['deer', 'hog'],
    speciesSource: 'BLM / TPWD drawn hunts',
    permit: 'Archery hunts for white-tailed and mule deer and feral hogs by TPWD public hunt drawing (no fee).',
    notes: ['Access to the Canadian River breaks is limited; read the drawn-hunt details before applying.'],
    links: [
      { label: 'Cross Bar Management Area (BLM)', url: 'https://www.blm.gov/visit/cross-bar-management-area' },
      { label: 'TPWD Public Hunt Drawings', url: 'https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/' },
    ],
  },
  {
    match: /^Fort Cavazos$/i,
    name: 'Fort Cavazos',
    category: 'military',
    agency: 'DOD',
    manager: 'U.S. Army',
    status: 'limited',
    access: ['military'],
    species: ['deer', 'turkey', 'hog', 'dove', 'waterfowl', 'upland', 'small', 'predator'],
    speciesSource: 'Installation hunting program (verify in iSportsman)',
    permit: 'Installation hunting permit and area check-in through iSportsman; training closures change daily.',
    links: [{ label: 'Fort Cavazos iSportsman', url: 'https://cavazos.isportsman.net/' }],
  },
  {
    match: /^Fort Bliss$/i,
    name: 'Fort Bliss (Texas portion)',
    category: 'military',
    agency: 'DOD',
    manager: 'U.S. Army',
    status: 'limited',
    access: ['military'],
    species: ['deer', 'dove', 'upland', 'small', 'predator', 'exotic'],
    speciesSource: 'Installation hunting program (verify in iSportsman)',
    permit: 'Installation hunting permit and check-in through iSportsman; most hunting areas are in New Mexico.',
    links: [{ label: 'Fort Bliss iSportsman', url: 'https://ftbliss.isportsman.net/' }],
  },
  {
    match: /^Joint Base San Antonio$/i,
    name: 'Joint Base San Antonio (Camp Bullis and others)',
    category: 'military',
    agency: 'DOD',
    manager: 'U.S. Air Force / Army',
    status: 'limited',
    access: ['military'],
    species: ['deer', 'turkey', 'hog', 'exotic'],
    speciesSource: 'Installation hunting program (verify in iSportsman)',
    permit: 'Hunting through iSportsman; eligibility may be limited to DoD ID card holders and guests.',
    links: [{ label: 'JBSA iSportsman', url: 'https://jbsa.isportsman.net/' }],
  },
];

function feature(e: FederalEntry, geom: Polygonal, source: string): LandFeature {
  return {
    type: 'Feature',
    geometry: geom,
    properties: {
      id: `${e.agency.toLowerCase()}-${slugify(e.name.replace(/\(.*?\)/g, ''))}`,
      name: e.name,
      category: e.category,
      agencies: [e.agency],
      manager: e.manager,
      status: e.status,
      access: e.access,
      permitSummary: e.permit,
      species: sortSpecies(e.species),
      speciesSource: e.species.length ? e.speciesSource : undefined,
      legalGame: e.legalGame,
      weapons: e.weapons ?? (e.archeryOnly?.length ? `Archery only for: ${e.archeryOnly.map((x) => SPECIES_LABELS[x]).join(', ')}.` : undefined),
      notes: e.notes ?? [],
      acres: Math.round(acresOf(geom)),
      counties: [],
      center: labelPoint(geom),
      bbox: bboxOf(geom),
      phone: e.phone,
      links: e.links,
      reservoir: e.reservoir,
      source,
    },
  };
}

/** Keep the polygon parts within `km` of the largest part. */
function mainCluster(geom: Polygonal, km: number): Polygonal {
  if (geom.type === 'Polygon') return geom;
  const parts = geom.coordinates.map((c) => ({ c, area: turf.area(turf.polygon(c)), center: turf.centroid(turf.polygon(c)) }));
  const big = parts.reduce((a, b) => (b.area > a.area ? b : a));
  const keep = parts.filter((p) => turf.distance(p.center, big.center, { units: 'kilometers' }) <= km).map((p) => p.c);
  return keep.length === 1 ? { type: 'Polygon', coordinates: keep[0] } : { type: 'MultiPolygon', coordinates: keep };
}

function group<T>(items: T[], key: (t: T) => string | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return m;
}

export async function loadFederal(): Promise<LandFeature[]> {
  const out: LandFeature[] = [];
  const pad = (where: string, offset = 0.0001) =>
    arcgisQuery<Record<string, any>>(SERVICES.padusFee, {
      where: `State_Nm='TX' AND ${where}`,
      outFields: 'OBJECTID,Unit_Nm,Loc_Nm,Mang_Name,Des_Tp,GIS_Acres,Agg_Src',
      maxAllowableOffset: offset,
      batchSize: 4,
      throttleMs: 1100,
    });

  log('Federal: national forests & grasslands (PAD-US)');
  const usfs = await pad("Mang_Name='USFS' AND Des_Tp IN ('NF','NG')", 0.00012);
  for (const [name, feats] of group(usfs, (f) => FORESTS.find((x) => x.match.test(String(f.properties.Unit_Nm ?? '').trim()))?.name)) {
    const e = FORESTS.find((x) => x.name === name);
    if (!e) continue;
    const geom = mergePolygons(feats.map((f) => toPolygonal(f.geometry)));
    if (geom) out.push(feature(e, roundGeom(geom), 'PAD-US 4.1 (USGS)'));
  }

  log('Federal: national wildlife refuges (USFWS)');
  const refugeWhere = `INTTYPE1 IN ('O','S') AND RSL_TYPE='NWR' AND FWSREGION='2' AND (${REFUGE_ORG_PREFIXES.map(
    (p) => `ORGNAME LIKE '${p}%'`,
  ).join(' OR ')})`;
  const refuges = await arcgisQuery<Record<string, any>>(FWS_INTEREST, {
    where: refugeWhere,
    outFields: 'OBJECTID,ORGNAME,INTTYPE1,SUM_GISACRES',
    maxAllowableOffset: 0.0001,
    batchSize: 10,
  });
  // FWS region 2 also covers Arizona, New Mexico and Oklahoma: keep only records that reach Texas.
  const inTexas = refuges.filter((f) => f.geometry && bboxIntersects(bboxOf(f.geometry), TEXAS_BBOX));
  if (inTexas.length < refuges.length) log(`  dropped ${refuges.length - inTexas.length} refuge records outside Texas`);
  for (const [name, feats] of group(inTexas, (f) => REFUGES.find((x) => x.match.test(String(f.properties.ORGNAME ?? '').trim()))?.name)) {
    const e = REFUGES.find((x) => x.name === name);
    if (!e) continue;
    const geom = mergePolygons(feats.map((f) => toPolygonal(f.geometry)));
    if (!geom) continue;
    const f = feature(e, roundGeom(geom), 'USFWS Interest boundaries (authoritative)');
    if (feats.some((x) => x.properties.INTTYPE1 === 'S')) {
      f.properties.notes = [...(f.properties.notes ?? []), 'Refuge land managed under an agreement on another agency’s property (for example Corps of Engineers land).'];
    }
    out.push(f);
  }
  const seen = new Set(out.map((f) => f.properties.name));
  for (const r of REFUGES) if (!seen.has(r.name)) log(`  ! no boundary for ${r.name}`);

  log('Federal: NPS, BLM and military (PAD-US)');
  const others = await pad(
    "((Mang_Name='NPS' AND Unit_Nm IN ('Big Thicket National Preserve','Amistad National Recreation Area','Lake Meredith National Recreation Area','Padre Island National Seashore','Big Bend National Park','Guadalupe Mountains National Park','Alibates Flint Quarries National Monument')) OR (Mang_Name='BLM' AND Unit_Nm='Oklahoma Field Office') OR (Mang_Name='DOD' AND Unit_Nm IN ('Fort Cavazos','Fort Bliss','Joint Base San Antonio')))",
    0.00015,
  );
  for (const [name, feats] of group(others, (f) => OTHER_FEDERAL.find((x) => x.match.test(String(f.properties.Unit_Nm ?? '').trim()))?.name)) {
    const e = OTHER_FEDERAL.find((x) => x.name === name);
    if (!e) continue;
    let geom = mergePolygons(feats.map((f) => toPolygonal(f.geometry)));
    // BLM's Oklahoma Field Office record also holds scattered tracts across Texas; keep the Cross Bar block.
    if (geom && e.agency === 'BLM') geom = mainCluster(geom, 30);
    if (geom) out.push(feature(e, roundGeom(geom), 'PAD-US 4.1 (USGS)'));
  }
  return out;
}
