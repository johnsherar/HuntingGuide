/** Filtering, sorting, facet counts and URL-hash state for the land list. */
import type { AccessType, Agency, Category, HuntStatus, LandFeature, LandProps, Method, Species } from '../types.ts';
import { AGENCY_LABELS, CATEGORY_LABELS, METHODS, SPECIES_LABELS } from '../types.ts';
import { distanceToGeometry, type LngLat } from './geo.ts';

export interface Filters {
  q: string;
  categories: Category[];
  access: AccessType[];
  species: Species[];
  /** Legal methods; with species, the method must be legal for one of the chosen game. */
  methods: Method[];
  statuses: HuntStatus[];
  agencies: Agency[];
  county: string;
  ecoregion: string;
  minAcres: number;
  /** Miles from the chosen location; 0 means any distance. */
  radius: number;
}

export const CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];
export const SPECIES = Object.keys(SPECIES_LABELS) as Species[];
export const AGENCIES = Object.keys(AGENCY_LABELS) as Agency[];
export const ACCESS: AccessType[] = ['license', 'aph', 'permit', 'draw', 'military'];
export const STATUSES: HuntStatus[] = ['open', 'limited', 'unknown', 'closed'];
export const DEFAULT_STATUSES: HuntStatus[] = ['open', 'limited', 'unknown'];
export const RADIUS_OPTIONS = [0, 25, 50, 100, 150, 250];
export const ACRE_OPTIONS = [0, 100, 1000, 5000, 20000, 100000];

export const DEFAULT_FILTERS: Filters = {
  q: '',
  categories: [],
  access: [],
  species: [],
  methods: [],
  statuses: DEFAULT_STATUSES,
  agencies: [],
  county: '',
  ecoregion: '',
  minAcres: 0,
  radius: 0,
};

export type SortKey = 'default' | 'distance' | 'name' | 'acres' | 'pressure';

export interface Origin {
  lngLat: LngLat;
  label: string;
  source: 'gps' | 'search';
}

export interface IndexedLand {
  f: LandFeature;
  text: string;
}

export interface Result {
  land: LandFeature;
  /** Miles from the origin (0 when inside), or null without an origin. */
  distance: number | null;
}

export type FacetKey = 'categories' | 'access' | 'species' | 'methods' | 'statuses' | 'agencies' | 'county' | 'ecoregion';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '');

export function buildIndex(features: LandFeature[]): IndexedLand[] {
  return features.map((f) => {
    const p = f.properties;
    const parts = [
      p.name,
      p.unit ? `unit ${p.unit}` : '',
      p.id,
      p.manager,
      CATEGORY_LABELS[p.category],
      ...p.agencies.map((a) => `${a} ${AGENCY_LABELS[a]}`),
      ...p.counties.map((c) => `${c} county`),
      ...(p.ecoregions ?? []),
    ];
    return { f, text: norm(parts.join(' | ')) };
  });
}

function anyOf<T>(selected: T[], values: readonly T[]): boolean {
  return selected.length === 0 || values.some((v) => selected.includes(v));
}

/**
 * Game groups on this land that can be hunted with one of the chosen methods
 * (every listed game group when no method is chosen).
 */
export function gameFor(p: LandProps, methods: readonly Method[]): Species[] {
  if (!methods.length) return p.species;
  return (p.means ?? []).filter((e) => e.m.some((m) => methods.includes(m))).map((e) => e.sp);
}

/** Methods legal on this land for one of the chosen game groups (any game when none is chosen). */
export function methodsFor(p: LandProps, species: readonly Species[]): Method[] {
  const set = new Set<Method>();
  for (const e of p.means ?? []) if (!species.length || species.includes(e.sp)) for (const m of e.m) set.add(m);
  return METHODS.filter((m) => set.has(m));
}

/** True when the land passes every filter except `skip` (used for facet counts). */
export function matches(item: IndexedLand, f: Filters, skip?: FacetKey): boolean {
  const p = item.f.properties;
  if (skip !== 'categories' && f.categories.length && !f.categories.includes(p.category)) return false;
  if (skip !== 'statuses' && !f.statuses.includes(p.status)) return false;
  if (skip !== 'access' && !anyOf(f.access, p.access)) return false;
  if (skip !== 'species' && !anyOf(f.species, gameFor(p, skip === 'methods' ? [] : f.methods))) return false;
  if (skip !== 'methods' && f.methods.length && !anyOf(f.methods, methodsFor(p, skip === 'species' ? [] : f.species))) return false;
  if (skip !== 'agencies' && !anyOf(f.agencies, p.agencies)) return false;
  if (skip !== 'county' && f.county && !p.counties.includes(f.county)) return false;
  if (skip !== 'ecoregion' && f.ecoregion && !(p.ecoregions ?? []).includes(f.ecoregion)) return false;
  if (f.minAcres > 0 && (p.acres ?? 0) < f.minAcres) return false;
  if (f.q.trim()) {
    const tokens = norm(f.q).split(/\s+/).filter(Boolean);
    if (!tokens.every((t) => item.text.includes(t))) return false;
  }
  return true;
}

const distanceCache = new WeakMap<Origin, Map<string, number>>();

/** Miles from the origin to the land's boundary (0 when the origin is inside). */
export function distanceTo(origin: Origin, land: LandFeature): number {
  let m = distanceCache.get(origin);
  if (!m) {
    m = new Map();
    distanceCache.set(origin, m);
  }
  const id = land.properties.id;
  let d = m.get(id);
  if (d === undefined) {
    d = distanceToGeometry(origin.lngLat, land.geometry, land.properties.bbox);
    m.set(id, d);
  }
  return d;
}

export function applyFilters(index: IndexedLand[], f: Filters, origin: Origin | null, sort: SortKey = 'default'): Result[] {
  const out: Result[] = [];
  for (const item of index) {
    if (!matches(item, f)) continue;
    const distance = origin ? distanceTo(origin, item.f) : null;
    if (origin && f.radius > 0 && distance! > f.radius) continue;
    out.push({ land: item.f, distance });
  }
  const key: SortKey = sort === 'default' ? (origin ? 'distance' : 'default') : sort;
  if (key === 'distance' && origin) out.sort((a, b) => a.distance! - b.distance!);
  else if (key === 'name') out.sort((a, b) => a.land.properties.name.localeCompare(b.land.properties.name));
  else if (key === 'acres') out.sort((a, b) => (b.land.properties.acres ?? 0) - (a.land.properties.acres ?? 0));
  else if (key === 'pressure') {
    // Fewest people per nearby public acre first; places without the measure (drawn-only, closed) last.
    const v = (r: Result) => r.land.properties.pressure?.demand?.perAcre ?? Infinity;
    out.sort((a, b) => v(a) - v(b));
  }
  return out;
}

/**
 * How many lands each option of a facet would show, given every other filter.
 * Lands outside the distance radius are excluded too.
 */
export function facetCounts(index: IndexedLand[], f: Filters, key: FacetKey, origin: Origin | null): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of index) {
    if (!matches(item, f, key)) continue;
    if (origin && f.radius > 0 && distanceTo(origin, item.f) > f.radius) continue;
    const p = item.f.properties;
    const values: readonly string[] =
      key === 'categories'
        ? [p.category]
        : key === 'statuses'
          ? [p.status]
          : key === 'access'
            ? p.access
            : key === 'species'
              ? gameFor(p, f.methods)
              : key === 'methods'
                ? methodsFor(p, f.species)
              : key === 'agencies'
                ? p.agencies
                : key === 'county'
                  ? p.counties
                  : (p.ecoregions ?? []);
    for (const v of new Set(values)) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return counts;
}

/** Number of filters that differ from the defaults (for the "Reset" affordance). */
export function activeFilterCount(f: Filters): number {
  let n = 0;
  if (f.q.trim()) n++;
  if (f.categories.length) n++;
  if (f.access.length) n++;
  if (f.species.length) n++;
  if (f.methods.length) n++;
  if (f.agencies.length) n++;
  if (f.county) n++;
  if (f.ecoregion) n++;
  if (f.minAcres) n++;
  if (f.radius) n++;
  if (!sameSet(f.statuses, DEFAULT_STATUSES)) n++;
  return n;
}

function sameSet<T>(a: T[], b: T[]): boolean {
  return a.length === b.length && a.every((v) => b.includes(v));
}

export function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

// ---------------------------------------------------------------------------
// URL hash state: #land=tpwd-711&cat=corps,wma&sp=deer ...

export interface UrlState {
  filters: Filters;
  sort: SortKey;
  land: string | null;
  tab: string | null;
  basemap: string | null;
  layers: string[] | null;
}

function pickList<T extends string>(raw: string | null, allowed: readonly T[]): T[] {
  if (!raw) return [];
  return raw.split(',').filter((v): v is T => (allowed as readonly string[]).includes(v));
}

export function parseHash(hash: string): UrlState {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const num = (k: string) => {
    const v = Number(params.get(k));
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  const statuses = params.has('st') ? pickList(params.get('st'), STATUSES) : DEFAULT_STATUSES;
  const sort = params.get('sort');
  return {
    filters: {
      q: params.get('q') ?? '',
      categories: pickList(params.get('cat'), CATEGORIES),
      access: pickList(params.get('acc'), ACCESS),
      species: pickList(params.get('sp'), SPECIES),
      methods: pickList(params.get('me'), METHODS),
      statuses,
      agencies: pickList(params.get('ag'), AGENCIES),
      county: params.get('co') ?? '',
      ecoregion: params.get('eco') ?? '',
      minAcres: num('min'),
      radius: num('r'),
    },
    sort: sort === 'distance' || sort === 'name' || sort === 'acres' || sort === 'pressure' ? sort : 'default',
    land: params.get('land'),
    tab: params.get('tab'),
    basemap: params.get('map'),
    layers: params.has('ly') ? (params.get('ly') ?? '').split(',').filter(Boolean) : null,
  };
}

export function buildHash(s: UrlState): string {
  const p = new URLSearchParams();
  const f = s.filters;
  if (s.land) p.set('land', s.land);
  if (s.land && s.tab && s.tab !== 'overview') p.set('tab', s.tab);
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.categories.length) p.set('cat', f.categories.join(','));
  if (f.access.length) p.set('acc', f.access.join(','));
  if (f.species.length) p.set('sp', f.species.join(','));
  if (f.methods.length) p.set('me', f.methods.join(','));
  if (!sameSet(f.statuses, DEFAULT_STATUSES)) p.set('st', f.statuses.join(','));
  if (f.agencies.length) p.set('ag', f.agencies.join(','));
  if (f.county) p.set('co', f.county);
  if (f.ecoregion) p.set('eco', f.ecoregion);
  if (f.minAcres) p.set('min', String(f.minAcres));
  if (f.radius) p.set('r', String(f.radius));
  if (s.sort !== 'default') p.set('sort', s.sort);
  if (s.basemap && s.basemap !== 'map') p.set('map', s.basemap);
  if (s.layers && s.layers.length) p.set('ly', s.layers.join(','));
  const str = p.toString().replace(/%2C/g, ',');
  return str ? `#${str}` : '';
}
