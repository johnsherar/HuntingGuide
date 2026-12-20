/**
 * Shared data model for the Texas Public Hunting Guide.
 *
 * The data pipeline (scripts/build-data) writes features that follow these
 * types, and the web app reads them. Keep both sides in sync.
 */
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from 'geojson';

/** Primary "land type" used for map colors and the main filter. */
export type Category =
  | 'wma' // TPWD Wildlife Management Area
  | 'phl' // TPWD Public Hunting Land (leased / cooperative units in the APH program)
  | 'dove' // TPWD Dove & Small Game lease
  | 'state-park' // State park offering public hunts in the APH program
  | 'corps' // U.S. Army Corps of Engineers lake project lands
  | 'forest' // National forest or national grassland (USFS)
  | 'refuge' // National wildlife refuge (USFWS)
  | 'nps' // National Park Service preserve, recreation area or seashore
  | 'blm' // Bureau of Land Management
  | 'military'; // Military installation with a permit-based hunting program

/**
 * Hunting availability.
 * - open: the public can hunt in season (with the permits listed in `access`)
 * - limited: drawn / lottery hunts or restricted programs only
 * - closed: no public hunting
 * - unknown: boundary is public land but hunting status has not been verified
 */
export type HuntStatus = 'open' | 'limited' | 'closed' | 'unknown';

/** What a hunter needs (beyond a Texas hunting license, which is always required). */
export type AccessType =
  | 'license' // hunting license (and stamps/endorsements) only
  | 'aph' // TPWD Annual Public Hunting Permit
  | 'permit' // free or fee permit from the managing agency (first-come)
  | 'draw' // drawn / lottery permit
  | 'military'; // installation access & hunting permit (e.g. iSportsman)

/** Game groups used for filtering. */
export type Species =
  | 'deer'
  | 'turkey'
  | 'hog'
  | 'dove'
  | 'waterfowl'
  | 'upland' // quail, pheasant
  | 'small' // squirrel, rabbit, hare
  | 'migratory' // woodcock, snipe, rails, gallinules, sandhill crane
  | 'javelina'
  | 'pronghorn'
  | 'exotic' // aoudad, nilgai, axis and other exotics
  | 'alligator'
  | 'predator'; // coyote, raccoon, bobcat, nutria and other furbearers

/** Legal hunting methods used for filtering. Crossbows count as archery; handguns follow rifles. */
export type Method = 'rifle' | 'shotgun' | 'muzzleloader' | 'archery' | 'airgun';

/** Which methods may be used for one game group on one land, and where that comes from. */
export interface MeansEntry {
  sp: Species;
  m: Method[];
  /**
   * area: the area's own rules restrict or confirm it; drawn: from TPWD drawn-hunt listings;
   * state: Texas statewide means and methods, because the area lists no rule of its own.
   */
  basis: 'area' | 'drawn' | 'state';
}

/** Agencies that own and/or administer hunting on a property. */
export type Agency =
  | 'TPWD'
  | 'USACE'
  | 'USFS'
  | 'USFWS'
  | 'NPS'
  | 'BLM'
  | 'DOD'
  | 'USBR'
  | 'RIVER' // river authority / water district
  | 'PRIVATE' // private cooperator (e.g. utility or timber company) leased by TPWD
  | 'TFS' // Texas A&M Forest Service (state forests)
  | 'LOCAL' // city or county
  | 'UNIVERSITY';

export interface LinkRef {
  label: string;
  url: string;
}

export interface LegalGameEntry {
  /** e.g. "Dove", "Archery Only Feral Hogs" */
  label: string;
  /** e.g. "Each day of North Zone Dove Season." */
  text: string;
}

export interface LandProps {
  /** Stable identifier, e.g. "tpwd-725", "corps-whitney", "usfs-sam-houston" */
  id: string;
  name: string;
  category: Category;
  /** Owner and/or hunting administrator, first is the primary manager. */
  agencies: Agency[];
  /** Human readable manager line, e.g. "TPWD on U.S. Army Corps of Engineers land" */
  manager: string;
  status: HuntStatus;
  access: AccessType[];
  /** One or two sentences describing what is needed to hunt. */
  permitSummary: string;
  species: Species[];
  /** Where the species list came from, shown in the UI. */
  speciesSource?: string;
  /** Legal game / season lines (TPWD map booklet or agency guide). */
  legalGame?: LegalGameEntry[];
  /** Weapon / means & methods restrictions. */
  weapons?: string;
  /** Additional rules worth knowing before you go. */
  notes?: string[];
  /** Acres (official if known, else computed from the boundary). */
  acres?: number;
  /** Counties the boundary touches. */
  counties: string[];
  /** Gould ecoregion(s) the boundary touches. */
  ecoregions?: string[];
  /** Representative point inside the boundary (used for labels, weather, distance). */
  center: [number, number];
  bbox: [number, number, number, number];
  /** TPWD unit number when applicable. */
  unit?: string;
  /** TPWD On-Site Registration requirement text. */
  osr?: string;
  phone?: string;
  links: LinkRef[];
  /** Water Data for Texas reservoir slug for lake-level info. */
  reservoir?: string;
  /** Data provenance for the boundary. */
  source: string;
  /** True when the geometry is a point because no public boundary was available. */
  approximate?: boolean;
  /** True when the point marks only the general area because the agency gives the exact spot to drawn hunters only. */
  locationWithheld?: boolean;
  /** TPWD drawn-hunt area codes for this land (details in drawn-hunts.json). */
  drawn?: string[];
  /** Legal methods by game group (built from drawn hunts, area rules and state law). */
  means?: MeansEntry[];
  /** Acres open to hunting, when the boundary also takes in water or closed areas (Corps lakes). */
  huntAcres?: number;
  /** How crowded the place is likely to be (see scripts/build-data/sources/pressure.ts). */
  pressure?: Pressure;
  /** Local-demand level 1–5, a flat copy of pressure.demand for map styling (map tiles cannot read nested values). */
  pressureLevel?: number;
}

/** Hunting-pressure measures for one land; each is present only where its data exists. */
export interface Pressure {
  /** Hunting visits reported by the managing agency for one fiscal year. */
  visits?: {
    count: number;
    /** Acres the count covers. */
    acres: number;
    year: string;
    /** unit: this place alone; usfs-texas: all national forests and grasslands in Texas together. */
    scope: 'unit' | 'usfs-texas';
  };
  /** TPWD drawn hunts in the latest season with results. */
  drawn?: {
    season: string;
    hunters: number;
    /** Hunt periods held. */
    hunts: number;
    /** Land acres, when the hunters were all on this land. */
    acres?: number;
  };
  /** Local demand for land open without a draw. */
  demand?: {
    /** People living within 60 miles (2020 census). */
    people: number;
    /** Acres of public hunting land open without a draw within 60 miles, this place included. */
    acres: number;
    /** people / acres */
    perAcre: number;
    /** Percentile among the places on the map (100 = most people per acre). */
    rank: number;
  };
}

export type LandGeometry = Polygon | MultiPolygon | Point;
export type LandFeature = Feature<LandGeometry, LandProps>;
export type LandCollection = FeatureCollection<LandGeometry, LandProps>;

/** Detail features inside TPWD units (compartments, no-hunt zones, parking, ...). */
export interface DetailProps {
  /** Normalized kind, e.g. "no-hunt", "parking", "road" (see DETAIL_LABELS). */
  kind: string;
  /** Original TPWD class label. */
  label?: string;
  /** Unit id (LandProps.id) the feature belongs to, if known. */
  landId?: string;
  name?: string;
  group: 'area' | 'facility' | 'route';
}

export interface ReservoirInfo {
  slug: string;
  name: string;
  lon: number;
  lat: number;
  /** Water level (ft above datum) */
  level?: number;
  conservationPool?: number;
  /** Percent of conservation storage full */
  percentFull?: number;
  /** Change in percent full over ~30 days */
  percentChange30d?: number;
  timestamp?: string;
}

/** One TPWD drawn hunt (a hunt category at one area) for the current season. */
export interface DrawnHunt {
  /** TPWD hunt category code, e.g. "ADE". */
  code: string;
  /** e.g. "Archery Deer" */
  title: string;
  /** Application fee per adult in dollars. */
  appFee?: number;
  /** TPWD showed the application period as over when the data was built. */
  expired?: boolean;
  /** Application deadline (ISO date). */
  deadline?: string;
  /** e.g. "1–4 people per application" */
  groupSize?: string;
  /** Adults must hold the Annual Public Hunting Permit to apply. */
  aphRequired?: boolean;
  /** Hunt periods as [first day, last day] ISO dates. */
  dates: [string, string][];
  bag?: string[];
  meansAllowed?: string;
  meansNotAllowed?: string;
  restrictions?: string;
  method?: string;
  baiting?: string;
  /** Permits (or groups) available this season. */
  available?: number;
  unit?: 'permits' | 'groups';
  /** Permit fee per adult and per youth hunter, in dollars. */
  feeAdult?: number;
  feeYouth?: number;
  ages?: string[];
  /** Last season's applications, permits (or groups) and hunter success rate (%). */
  lastYear?: { applications?: number; permits?: number; success?: number };
  /** Standby hunters may be taken on the first day. */
  standby?: boolean;
  brochure?: string;
  notes?: string[];
}

/** Results of all TPWD drawn hunts at one area in one season. */
export interface HarvestSeason {
  /** e.g. "2025-26" */
  season: string;
  /** Hunt periods held. */
  hunts: number;
  hunters: number;
  successful: number;
  /** Animals taken, by game group. */
  harvest: Partial<Record<Species, number>>;
}

export interface DrawnArea {
  code: string;
  name: string;
  /** TPWD area page with the hunts and the application links. */
  url: string;
  notice?: string;
  hunts: DrawnHunt[];
  /** Past seasons, newest first. */
  history?: HarvestSeason[];
}

export interface DrawnHuntsFile {
  season: string;
  retrieved: string;
  areas: Record<string, DrawnArea>;
}

/** USDA Cropland Data Layer acres around each land (crops.json). */
export interface CropsFile {
  year: number;
  /** The box around each land reaches this many miles past its boundary. */
  bufferMiles: number;
  lands: Record<string, CropArea>;
}

export interface CropArea {
  /** Acres in the box, and acres of it in crops. */
  boxAcres: number;
  cropAcres: number;
  /** [crop, acres] for crops of at least 10 acres, largest first (at most 20). */
  top: [string, number][];
}

export interface TideStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Reference stations have predictions for every hour; subordinate ones only highs and lows. */
  harmonic: boolean;
  /** The station also measures the water level. */
  measured: boolean;
}

export interface TidesFile {
  stations: Record<string, TideStation>;
  /** Land id → [station id, miles from the land] for stations within 10 miles, nearest first. */
  lands: Record<string, [string, number][]>;
}

/** Who may drive a Forest Service route: highway-legal vehicles only, all vehicles, or off-highway vehicles. */
export type MvumVehicles = 'highway' | 'all' | 'ohv';

/** A road or trail on a Forest Service Motor Vehicle Use Map (overlays/mvum.geojson). */
export interface MvumProps {
  /** Forest road or trail number, e.g. "532" or "209B". */
  num: string;
  name?: string;
  kind: 'road' | 'trail';
  vehicles: MvumVehicles;
  /**
   * Open period as month*100+day: s1 901 and e1 215 for Sep 1 – Feb 15; 101–1231 is all year.
   * Flat numbers, because map tiles turn nested arrays into strings.
   */
  s1: number;
  e1: number;
  /** A second open period, when there is one. */
  s2?: number;
  e2?: number;
  /** "gravel", "paved", "dirt" or "improved dirt". */
  surface?: string;
  /** Roads maintained for high-clearance vehicles only. */
  highClearance?: boolean;
  district?: string;
}

export interface DataMeta {
  generated: string;
  counts: Record<string, number>;
  sources: { name: string; url: string; retrieved: string; notes?: string }[];
  season: string;
}

export const CATEGORY_LABELS: Record<Category, string> = {
  wma: 'Wildlife Management Areas',
  phl: 'TPWD Public Hunting Lands',
  dove: 'Dove & Small Game Leases',
  'state-park': 'State Parks & Natural Areas',
  corps: 'Army Corps of Engineers Lakes',
  forest: 'National Forests & Grasslands',
  refuge: 'National Wildlife Refuges',
  nps: 'National Park Service',
  blm: 'Bureau of Land Management',
  military: 'Military Installations',
};

/** Singular form for one land, e.g. the detail panel subtitle. */
export const CATEGORY_SINGULAR: Record<Category, string> = {
  wma: 'Wildlife Management Area',
  phl: 'TPWD Public Hunting Land',
  dove: 'Dove & Small Game Lease',
  'state-park': 'State Park or Natural Area',
  corps: 'Army Corps of Engineers Lake',
  forest: 'National Forest or Grassland',
  refuge: 'National Wildlife Refuge',
  nps: 'National Park Service',
  blm: 'Bureau of Land Management',
  military: 'Military Installation',
};

export const SPECIES_LABELS: Record<Species, string> = {
  deer: 'Deer',
  turkey: 'Turkey',
  hog: 'Feral hog',
  dove: 'Dove',
  waterfowl: 'Waterfowl',
  upland: 'Quail & pheasant',
  small: 'Squirrel & rabbit',
  migratory: 'Woodcock, snipe & crane',
  javelina: 'Javelina',
  pronghorn: 'Pronghorn',
  exotic: 'Exotics & aoudad',
  alligator: 'Alligator',
  predator: 'Predators & furbearers',
};

export const METHODS: Method[] = ['rifle', 'shotgun', 'muzzleloader', 'archery', 'airgun'];

export const METHOD_LABELS: Record<Method, string> = {
  rifle: 'Rifle',
  shotgun: 'Shotgun',
  muzzleloader: 'Muzzleloader',
  archery: 'Archery',
  airgun: 'Air gun',
};

export const ACCESS_LABELS: Record<AccessType, string> = {
  license: 'Hunting license only',
  aph: 'TPWD Annual Public Hunting (APH) Permit',
  permit: 'Agency permit (first-come)',
  draw: 'Drawn / lottery hunts',
  military: 'Military installation permit',
};

export const STATUS_LABELS: Record<HuntStatus, string> = {
  open: 'Open to public hunting',
  limited: 'Drawn / restricted hunts only',
  closed: 'Closed to hunting',
  unknown: 'Hunting status not verified',
};

export const AGENCY_LABELS: Record<Agency, string> = {
  TPWD: 'Texas Parks & Wildlife',
  USACE: 'Army Corps of Engineers',
  USFS: 'U.S. Forest Service',
  USFWS: 'U.S. Fish & Wildlife Service',
  NPS: 'National Park Service',
  BLM: 'Bureau of Land Management',
  DOD: 'Department of Defense',
  USBR: 'Bureau of Reclamation',
  RIVER: 'River authority / water district',
  PRIVATE: 'Private cooperator (TPWD lease)',
  TFS: 'Texas A&M Forest Service',
  LOCAL: 'City or county',
  UNIVERSITY: 'University',
};
