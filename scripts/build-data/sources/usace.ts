/**
 * U.S. Army Corps of Engineers lake projects in Texas.
 *
 * Boundaries: PAD-US 4.1 "Fee Managers" (Fort Worth District recreation areas)
 * and the Tulsa District site boundary service (Lake Texoma).
 * Hunting rules: USACE Fort Worth District 2026-2027 Public Hunting Guide.
 */
import type { Point } from 'geojson';
import type { AccessType, HuntStatus, LandFeature, LinkRef, Species } from '../../../src/types.ts';
import { arcgisQuery, SERVICES } from '../arcgis.ts';
import { acresOf, bboxOf, clipTo, labelPoint, mergePolygons, roundGeom, toPolygonal, type Polygonal } from '../geo.ts';
import { EAST_TX_ALL_GAME, sortSpecies } from '../species.ts';
import { log } from '../util.ts';

export const SWF_GUIDE_URL =
  'https://www.swf-wc.usace.army.mil/lake/Fort%20Worth%20District%20Hunting%20Guide%202026-2027_FINAL_11%20AUG%202026.pdf';
const SWF_LAKE = (slug: string) => `https://www.swf-wc.usace.army.mil/${slug}/`;
const RECGOV_HUNT = 'https://www.recreation.gov/';

const DISTRICT_RULES =
  'Fort Worth District rules: no pistols, buckshot or air guns; rifles only where a lake allows them (Lake O’ the Pines, Wright Patman); non-toxic shot for waterfowl. Hunting is allowed only in designated public hunting areas — check the lake’s hunting map.';

interface CorpsLake {
  /** PAD-US Loc_Nm (Fort Worth District) or a special key. */
  key: string;
  name: string;
  swf?: string;
  twdb?: string;
  status: HuntStatus;
  access: AccessType[];
  huntAcres?: number;
  species: Species[];
  archeryOnly?: Species[];
  permit: string;
  weapons?: string;
  notes?: string[];
  phone?: string;
  links?: LinkRef[];
  /** TPWD unit that administers hunting on (part of) the project. */
  tpwd?: string;
  district?: string;
}

const PERMIT_WHITNEY_AQUILLA =
  'Texas hunting license plus a USACE hunting permit (Recreation.gov); one permit covers Whitney and Aquilla lakes.';

export const CORPS_LAKES: CorpsLake[] = [
  {
    key: 'AQUILLA',
    name: 'Aquilla Lake',
    swf: 'aquilla',
    twdb: 'aquilla',
    status: 'open',
    access: ['permit'],
    huntAcres: 4000,
    species: ['dove', 'small', 'waterfowl', 'turkey', 'hog', 'deer'],
    archeryOnly: ['deer', 'hog'],
    permit: PERMIT_WHITNEY_AQUILLA,
    weapons: 'Deer and feral hog: archery only.',
    phone: '(254) 622-3332',
  },
  {
    key: 'BARDWELL',
    name: 'Bardwell Lake',
    swf: 'bardwell',
    twdb: 'bardwell',
    status: 'open',
    access: ['license'],
    huntAcres: 2528,
    species: ['dove', 'small', 'waterfowl', 'migratory', 'hog'],
    permit: 'Texas hunting license; no USACE permit required.',
    weapons: 'Feral hogs north of SH 34 only, archery or shotgun slugs.',
    phone: '(972) 875-5711',
  },
  {
    key: 'BELTON',
    name: 'Belton Lake',
    swf: 'belton',
    twdb: 'belton',
    status: 'open',
    access: ['license', 'draw'],
    huntAcres: 2692,
    species: ['deer', 'hog', 'dove', 'upland', 'migratory', 'small', 'waterfowl'],
    archeryOnly: ['deer', 'hog'],
    permit: 'Texas hunting license. White-tailed deer by USACE archery lottery permit only; no permit for other game. APH permit not required.',
    weapons: 'Feral hogs: archery, year-round except during deer season.',
    phone: '(254) 742-3050',
  },
  {
    key: 'BENBROOK',
    name: 'Benbrook Lake',
    swf: 'benbrook',
    twdb: 'benbrook',
    status: 'limited',
    access: ['draw'],
    huntAcres: 1400,
    species: ['dove', 'upland', 'turkey', 'small', 'waterfowl', 'deer', 'hog'],
    archeryOnly: ['deer', 'hog', 'turkey'],
    permit: 'USACE hunting permit required, issued by random drawing.',
    weapons: 'Deer, feral hog and turkey: archery only.',
    phone: '(817) 292-2400',
  },
  {
    key: 'CANYON',
    name: 'Canyon Lake',
    swf: 'canyon',
    twdb: 'canyon',
    status: 'closed',
    access: [],
    species: [],
    permit: 'Closed to hunting.',
    phone: '(830) 964-3341',
  },
  {
    key: 'COOPER',
    name: 'Jim Chapman Lake (Cooper Lake)',
    swf: 'cooper',
    twdb: 'jim-chapman',
    status: 'open',
    access: ['aph'],
    huntAcres: 9460,
    species: [],
    permit: 'Hunting on project lands is administered by TPWD as Cooper WMA: Texas hunting license plus APH permit.',
    tpwd: 'Cooper WMA',
    phone: '(903) 945-2108',
  },
  {
    key: 'GEORGETOWN',
    name: 'Lake Georgetown',
    swf: 'georgetown',
    twdb: 'georgetown',
    status: 'limited',
    access: ['draw'],
    huntAcres: 3000,
    species: ['deer', 'hog', 'small', 'waterfowl'],
    archeryOnly: ['deer', 'hog'],
    permit:
      'USACE permit by drawing on Recreation.gov: archery deer/hog ($10 application + $100 permit) and small game/waterfowl ($10 application + $15 permit). Season Sept. 27 – Jan. 11.',
    weapons: 'Deer and feral hog: archery only.',
    phone: '(512) 930-5253',
    links: [{ label: 'Recreation.gov permits', url: RECGOV_HUNT }],
  },
  {
    key: 'GRANGER',
    name: 'Granger Lake',
    swf: 'granger',
    twdb: 'granger',
    status: 'open',
    access: ['aph', 'draw'],
    huntAcres: 10887,
    species: [],
    archeryOnly: ['deer', 'hog'],
    permit:
      'Hunting is administered by TPWD as Granger WMA (APH permit, electronic OSR). Deer by TPWD drawn (e-postcard) permit; deer and hog archery only.',
    tpwd: 'Granger PHL',
    phone: '(512) 859-2668',
  },
  {
    key: 'GRAPEVINE',
    name: 'Grapevine Lake',
    swf: 'grapevine',
    twdb: 'grapevine',
    status: 'open',
    access: ['permit', 'draw'],
    huntAcres: 2300,
    species: ['deer', 'hog', 'waterfowl'],
    archeryOnly: ['deer', 'hog'],
    permit:
      'USACE permit required: deer/hog archery by lottery; 500 waterfowl permits by lottery; 800 general permits first-come starting Aug. 15.',
    phone: '(817) 865-2600',
  },
  {
    key: 'HORDS CREEK',
    name: 'Hords Creek Lake',
    swf: 'hords',
    twdb: 'hords-creek',
    status: 'closed',
    access: [],
    species: [],
    permit: 'Closed to public hunting (special youth events only).',
    phone: '(325) 625-2322',
  },
  {
    key: 'JOE POOL',
    name: 'Joe Pool Lake',
    swf: 'joepool',
    twdb: 'joe-pool',
    status: 'closed',
    access: [],
    species: [],
    permit: 'Closed to hunting.',
    phone: '(972) 298-2744',
  },
  {
    key: "O' THE PINES",
    name: 'Lake O’ the Pines',
    swf: 'lakeopines',
    twdb: 'lake-o-the-pines',
    status: 'open',
    access: ['license'],
    huntAcres: 4500,
    species: EAST_TX_ALL_GAME,
    permit: 'Texas hunting license; no USACE permit required. Game and seasons follow the Texas Outdoor Annual.',
    weapons:
      'Rifles allowed south of the dam/west of Cypress Creek and north of Hwy 155; muzzleloaders allowed. No hunting June 1 – Aug. 31. No baiting.',
    phone: '(903) 665-3911',
  },
  {
    key: 'LAVON',
    name: 'Lavon Lake',
    swf: 'lavon',
    twdb: 'lavon',
    status: 'open',
    access: ['permit'],
    huntAcres: 6500,
    species: ['dove', 'small', 'waterfowl', 'migratory', 'hog'],
    permit: 'USACE hunting permit required (issued Aug. 15 – Nov. 15 through Texas A&M). No deer hunting.',
    notes: ['Waterfowl hunting in designated areas 1–14.'],
    phone: '(972) 442-3141',
    links: [{ label: 'Lavon Lake hunting permits', url: 'https://lavonlakehunting.tamu.edu/' }],
  },
  {
    key: 'LEWISVILLE',
    name: 'Lewisville Lake',
    swf: 'lewisville',
    twdb: 'lewisville',
    status: 'open',
    access: ['permit', 'draw'],
    huntAcres: 9138,
    species: ['deer', 'dove', 'upland', 'small', 'migratory', 'hog', 'waterfowl', 'turkey', 'predator'],
    archeryOnly: ['deer', 'hog'],
    permit:
      'USACE hunting permit required. White-tailed deer by archery lottery (Hickory Creek). Lands north of Hwy 380 are managed by the City of Denton: (940) 349-8230.',
    phone: '(469) 645-9100',
  },
  {
    key: 'NAVARRO MILLS',
    name: 'Navarro Mills Lake',
    swf: 'navarro',
    twdb: 'navarro-mills',
    status: 'open',
    access: ['license', 'permit'],
    huntAcres: 5500,
    species: ['deer', 'dove', 'small', 'waterfowl', 'hog'],
    archeryOnly: ['deer'],
    permit: 'Texas hunting license; USACE permit required for deer only (archery).',
    phone: '(254) 578-1431',
  },
  {
    key: 'O.C. FISHER',
    name: 'O.C. Fisher Lake',
    swf: undefined,
    twdb: 'o-c-fisher',
    status: 'open',
    access: ['aph', 'draw'],
    huntAcres: 8645,
    species: ['deer', 'turkey', 'javelina'],
    permit:
      'About 4,000 acres are hunted as TPWD’s San Angelo State Park unit (APH permit). Angelo State University manages a 4,645-acre area with its own permit/fee drawing for white-tailed deer, turkey and javelina: (325) 942-2027.',
    tpwd: 'San Angelo SP',
    phone: '(325) 949-4757',
  },
  {
    key: 'PROCTOR',
    name: 'Proctor Lake',
    swf: 'proctor',
    twdb: 'proctor',
    status: 'open',
    access: ['permit'],
    huntAcres: 2500,
    species: ['waterfowl', 'dove', 'small', 'hog'],
    permit:
      'Free USACE permit for the Sabana, Upper Leon and Rush Creek hunting areas; waterfowl hunting on the main lake needs no permit. No deer, turkey or quail hunting.',
    phone: '(254) 879-2424',
  },
  {
    key: 'RAY ROBERTS',
    name: 'Ray Roberts Lake',
    swf: 'rayroberts',
    twdb: 'ray-roberts',
    status: 'open',
    access: ['aph'],
    huntAcres: 11811,
    species: [],
    permit: 'Hunting is administered by TPWD as Ray Roberts Public Hunting Land: Texas hunting license plus APH permit.',
    tpwd: 'Ray Roberts PHL',
    phone: '(469) 645-9112',
  },
  {
    key: 'SAM RAYBURN',
    name: 'Sam Rayburn Lake',
    swf: 'samray',
    twdb: 'sam-rayburn',
    status: 'open',
    access: ['license'],
    huntAcres: 6000,
    species: EAST_TX_ALL_GAME,
    permit: 'Texas hunting license; no USACE permit required. Game and seasons follow the Texas Outdoor Annual.',
    weapons: 'Muzzleloaders allowed; shotgun slugs during general season; no rifles or pistols. No baiting.',
    phone: '(409) 384-5716',
  },
  {
    key: 'SOMERVILLE',
    name: 'Somerville Lake',
    swf: 'somerville',
    twdb: 'somerville',
    status: 'open',
    access: ['permit', 'draw', 'aph'],
    huntAcres: 3000,
    species: ['waterfowl', 'hog'],
    permit:
      'USACE permit required: lottery waterfowl blinds on Recreation.gov plus a free first-come waterfowl area. TPWD’s Somerville WMA (3,180 acres, APH permit) is shown separately: (979) 535-7763.',
    tpwd: 'Somerville PHL',
    phone: '(979) 596-1622',
    links: [{ label: 'Somerville waterfowl lottery (Recreation.gov)', url: 'https://www.recreation.gov/permits/5282828' }],
  },
  {
    key: 'STILLHOUSE',
    name: 'Stillhouse Hollow Lake',
    swf: 'stillhouse',
    twdb: 'stillhouse-hollow',
    status: 'open',
    access: ['license'],
    huntAcres: 4451,
    species: ['dove', 'upland', 'migratory', 'waterfowl'],
    permit: 'Texas hunting license; no USACE permit required.',
    weapons: 'Shotguns only. No deer or feral hog hunting.',
    phone: '(254) 939-2461',
  },
  {
    key: 'WACO',
    name: 'Waco Lake',
    swf: 'waco',
    twdb: 'waco',
    status: 'open',
    access: ['permit'],
    huntAcres: 3000,
    species: ['dove', 'small', 'hog', 'waterfowl', 'predator', 'deer', 'exotic'],
    archeryOnly: ['deer', 'hog', 'exotic'],
    permit: 'USACE hunting permit required for all hunting ($15 on Recreation.gov, valid through Aug. 31, 2027).',
    weapons: 'Deer, feral hog and exotics: archery only.',
    phone: '(254) 756-5359',
  },
  {
    key: 'WHITNEY POINT',
    name: 'Lake Whitney',
    swf: 'whitney',
    twdb: 'whitney',
    status: 'open',
    access: ['permit'],
    huntAcres: 14000,
    species: ['dove', 'small', 'waterfowl', 'turkey', 'hog', 'deer'],
    archeryOnly: ['deer', 'hog'],
    permit: PERMIT_WHITNEY_AQUILLA,
    weapons: 'Deer and feral hog: archery only.',
    phone: '(254) 622-3332',
  },
  {
    key: 'WRIGHT PATMAN',
    name: 'Wright Patman Lake',
    swf: 'wrightpatman',
    twdb: 'wright-patman',
    status: 'open',
    access: ['license', 'permit'],
    huntAcres: 54358,
    species: ['dove', 'small', 'waterfowl', 'hog', 'migratory', 'deer'],
    permit: 'Texas hunting license; a USACE permit is needed only for ATV use.',
    weapons: 'Rifles allowed except east of US 59; muzzleloaders allowed. No turkey hunting. Hand baiting allowed.',
    phone: '(903) 838-8781',
  },
];

/** Projects outside the Fort Worth District guide. */
const TEXOMA: CorpsLake = {
  key: 'TEXOMA',
  name: 'Lake Texoma (Texas side)',
  twdb: 'texoma',
  status: 'open',
  access: ['license'],
  species: ['deer', 'hog', 'dove', 'waterfowl', 'upland', 'small', 'predator'],
  permit:
    'Tulsa District project. Hunting follows Texas regulations in designated public hunting areas; check with the Lake Texoma project office for maps and closures.',
  notes: ['Hagerman National Wildlife Refuge, on the Big Mineral arm, has its own refuge rules and is shown separately.'],
  phone: '(903) 465-4990',
  links: [
    { label: 'Lake Texoma recreation (USACE Tulsa District)', url: 'https://www.swt.usace.army.mil/Locations/Tulsa-District-Lakes/Oklahoma/Lake-Texoma/Lake-Texoma-Recreation/' },
    { label: 'Tulsa District hunting information and area maps', url: 'https://www.swt.usace.army.mil/Missions/Recreation/Hunting-Information/' },
  ],
  district: 'Tulsa District',
};

const WALLISVILLE = {
  name: 'Wallisville Lake Project',
  center: [-94.73, 29.815] as [number, number],
  permit:
    'Free USACE permits from the project office: waterfowl (applications taken through the season; shotguns only, shooting ends at noon), ' +
    'small game (rabbit, squirrel and nutria; 25 first-come permits from a January application window for a Feb. 1–May 31 season) ' +
    'and feral hog removal with dogs (limited slots, full for 2026–27).',
  species: ['waterfowl', 'small', 'hog', 'predator'] as Species[],
  phone: '(409) 389-2285',
  url: 'https://www.swg.usace.army.mil/Locations/Galveston-District-Field-Offices/Wallisville-Lake-Project-Office/',
};

/** Town Bluff Dam / B.A. Steinhagen Lake — no public boundary; shown at the dam. */
const TOWN_BLUFF = {
  name: 'Town Bluff Dam / B.A. Steinhagen Lake (USACE)',
  center: [-94.16, 30.795] as [number, number],
  permit:
    'USACE permit required. Archery and muzzleloader only; no rifles; no baiting. TPWD’s Angelina-Neches/Dam B WMA (about 13,000 acres) on this lake is shown separately.',
  species: ['dove', 'upland', 'small', 'waterfowl', 'deer', 'hog'] as Species[],
  phone: '(409) 429-3491',
};

function corpsFeature(lake: CorpsLake, geom: Polygonal | Point, approximate = false): LandFeature {
  const id = `corps-${lake.key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  const links: LinkRef[] = [];
  if (lake.swf) links.push({ label: `${lake.name} (USACE)`, url: SWF_LAKE(lake.swf) });
  if (!lake.district) links.push({ label: 'USACE Fort Worth District 2026-27 Hunting Guide (PDF)', url: SWF_GUIDE_URL });
  links.push(...(lake.links ?? []));
  const notes: string[] = [];
  if (lake.huntAcres) {
    notes.push(
      `The outline is the whole Corps project (lake surface, parks and other closed areas included). About ${lake.huntAcres.toLocaleString('en-US')} acres are open to hunting.`,
    );
  }
  if (lake.status !== 'closed' && !lake.district) notes.push(DISTRICT_RULES);
  if (lake.tpwd) notes.push(`TPWD unit on this project: ${lake.tpwd} (shown separately with its own rules).`);
  notes.push(...(lake.notes ?? []));
  const agencies: LandFeature['properties']['agencies'] = ['USACE'];
  if (lake.tpwd) agencies.push('TPWD');
  if (lake.key === 'O.C. FISHER') agencies.push('UNIVERSITY');
  if (lake.key === 'LEWISVILLE') agencies.push('RIVER');
  return {
    type: 'Feature',
    geometry: geom,
    properties: {
      id,
      name: lake.name,
      category: 'corps',
      agencies,
      manager: `U.S. Army Corps of Engineers, ${lake.district ?? 'Fort Worth District'}`,
      status: lake.status,
      access: lake.access,
      permitSummary: lake.permit,
      species: sortSpecies(lake.species),
      speciesSource:
        lake.species === EAST_TX_ALL_GAME
          ? 'USACE guide: game per the Texas Outdoor Annual'
          : lake.district
            ? 'Texas regulations (verify with the project office)'
            : 'USACE Fort Worth District 2026-27 Hunting Guide',
      weapons: lake.weapons,
      notes,
      acres: geom.type === 'Point' ? lake.huntAcres : Math.round(acresOf(geom)),
      huntAcres: geom.type === 'Point' ? undefined : lake.huntAcres,
      counties: [],
      center: labelPoint(geom),
      bbox: bboxOf(geom),
      phone: lake.phone,
      links,
      reservoir: lake.twdb,
      source: approximate ? 'Approximate location' : lake.district ? 'USACE Tulsa District site boundary' : 'PAD-US 4.1 (USGS)',
      approximate: approximate || undefined,
    },
  };
}

function pointFeature(
  id: string,
  name: string,
  center: [number, number],
  props: Partial<LandFeature['properties']>,
): LandFeature {
  const geom: Point = { type: 'Point', coordinates: center };
  return {
    type: 'Feature',
    geometry: geom,
    properties: {
      id,
      name,
      category: 'corps',
      agencies: ['USACE'],
      manager: 'U.S. Army Corps of Engineers',
      status: 'open',
      access: ['permit'],
      permitSummary: '',
      species: [],
      counties: [],
      center,
      bbox: [center[0], center[1], center[0], center[1]],
      links: [],
      source: 'Approximate location',
      approximate: true,
      ...props,
    },
  };
}

export async function loadCorps(texas: Polygonal | null): Promise<LandFeature[]> {
  log('USACE: PAD-US recreation areas');
  const feats = await arcgisQuery<Record<string, any>>(SERVICES.padusFee, {
    where: "State_Nm='TX' AND Mang_Name='USACE' AND Des_Tp='REC'",
    outFields: 'OBJECTID,Unit_Nm,Loc_Nm,GIS_Acres',
    maxAllowableOffset: 0.0001,
    batchSize: 5,
    throttleMs: 1100,
  });
  const out: LandFeature[] = [];
  const byKey = new Map<string, Polygonal[]>();
  for (const f of feats) {
    const key = String(f.properties.Loc_Nm ?? '').trim().toUpperCase();
    const g = toPolygonal(f.geometry);
    if (!g) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), g]);
  }
  for (const lake of CORPS_LAKES) {
    const parts = byKey.get(lake.key);
    if (!parts) {
      log(`  ! no PAD-US boundary for ${lake.name}`);
      continue;
    }
    const geom = mergePolygons(parts);
    if (geom) out.push(corpsFeature(lake, roundGeom(geom)));
  }
  for (const key of byKey.keys()) {
    if (!CORPS_LAKES.some((l) => l.key === key)) log(`  (unmapped PAD-US USACE area: ${key})`);
  }

  log('USACE: Lake Texoma (Tulsa District)');
  try {
    const tx = await arcgisQuery<Record<string, any>>(SERVICES.usaceTulsaFee, {
      where: "projID='TEXOMA'",
      maxAllowableOffset: 0.0001,
      batchSize: 5,
    });
    let geom = mergePolygons(tx.map((f) => toPolygonal(f.geometry)));
    if (geom && texas) geom = clipTo(geom, texas);
    if (geom) out.push(corpsFeature(TEXOMA, roundGeom(geom)));
  } catch (err) {
    log(`  ! Lake Texoma boundary unavailable: ${String(err)}`);
  }

  out.push(
    pointFeature('corps-wallisville', WALLISVILLE.name, WALLISVILLE.center, {
      manager: 'U.S. Army Corps of Engineers, Galveston District',
      access: ['permit'],
      permitSummary: WALLISVILLE.permit,
      species: sortSpecies(WALLISVILLE.species),
      speciesSource: 'USACE Wallisville Lake Project Office',
      phone: WALLISVILLE.phone,
      notes: ['No public boundary is published for this project; the marker is approximate.'],
      links: [{ label: 'Wallisville Lake Project Office (USACE)', url: WALLISVILLE.url }],
    }),
    pointFeature('corps-town-bluff', TOWN_BLUFF.name, TOWN_BLUFF.center, {
      manager: 'U.S. Army Corps of Engineers, Fort Worth District',
      access: ['permit'],
      permitSummary: TOWN_BLUFF.permit,
      species: sortSpecies(TOWN_BLUFF.species),
      speciesSource: 'USACE Fort Worth District 2026-27 Hunting Guide',
      phone: TOWN_BLUFF.phone,
      acres: 875,
      reservoir: 'b-a-steinhagen',
      notes: [
        'About 875 acres of USACE land are open to hunting. No separate public boundary is available; the marker is at the dam.',
        DISTRICT_RULES,
      ],
      links: [
        { label: 'Town Bluff Dam / B.A. Steinhagen Lake (USACE)', url: SWF_LAKE('townbluff') },
        { label: 'USACE Fort Worth District 2026-27 Hunting Guide (PDF)', url: SWF_GUIDE_URL },
      ],
    }),
  );
  return out;
}
