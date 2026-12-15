import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  applyFilters,
  buildHash,
  buildIndex,
  DEFAULT_FILTERS,
  facetCounts,
  parseHash,
  toggle,
  type Filters,
  type Origin,
  type UrlState,
} from '../src/lib/filters.ts';
import { land } from './fixtures.ts';

const lands = [
  land({
    id: 'tpwd-711',
    name: 'Somerville PHL',
    category: 'phl',
    unit: '711',
    counties: ['Burleson', 'Lee'],
    ecoregions: ['Post Oak Savannah'],
    species: ['deer', 'hog', 'waterfowl'],
    means: [
      { sp: 'deer', m: ['archery'], basis: 'area' },
      { sp: 'hog', m: ['rifle', 'archery'], basis: 'drawn' },
      { sp: 'waterfowl', m: ['shotgun', 'archery'], basis: 'state' },
    ],
    acres: 3000,
    center: [-96.6, 30.3],
  }),
  land({
    id: 'corps-whitney',
    name: 'Lake Whitney',
    category: 'corps',
    agencies: ['USACE'],
    access: ['license'],
    counties: ['Bosque', 'Hill'],
    ecoregions: ['Cross Timbers and Prairies'],
    species: ['deer', 'dove'],
    means: [
      { sp: 'deer', m: ['rifle', 'shotgun', 'muzzleloader', 'archery'], basis: 'state' },
      { sp: 'dove', m: ['shotgun', 'archery'], basis: 'state' },
    ],
    acres: 15000,
    center: [-97.4, 31.9],
  }),
  land({
    id: 'usfws-anahuac',
    name: 'Anahuac NWR',
    category: 'refuge',
    agencies: ['USFWS'],
    access: ['permit'],
    status: 'limited',
    counties: ['Chambers'],
    species: ['waterfowl'],
    acres: 34000,
    center: [-94.5, 29.6],
  }),
  land({ id: 'nps-closed', name: 'Closed Park', category: 'nps', agencies: ['NPS'], access: [], status: 'closed', acres: 500, center: [-103.2, 29.3] }),
  land({ id: 'tpwd-dove-1', name: 'Café Field Dove Lease', category: 'dove', counties: ['Lee'], species: ['dove'], means: [{ sp: 'dove', m: ['shotgun'], basis: 'area' }], acres: 120, center: [-96.9, 30.2] }),
];
const index = buildIndex(lands);
const ids = (f: Partial<Filters>, origin: Origin | null = null, sort: Parameters<typeof applyFilters>[3] = 'default') =>
  applyFilters(index, { ...DEFAULT_FILTERS, ...f }, origin, sort).map((r) => r.land.properties.id);

describe('applyFilters', () => {
  it('hides closed land by default and keeps data order', () => {
    expect(ids({})).toEqual(['tpwd-711', 'corps-whitney', 'usfws-anahuac', 'tpwd-dove-1']);
  });

  it('uses any-of within a facet and all-of across facets', () => {
    expect(ids({ categories: ['phl', 'corps'] })).toEqual(['tpwd-711', 'corps-whitney']);
    expect(ids({ species: ['dove', 'waterfowl'] })).toEqual(['tpwd-711', 'corps-whitney', 'usfws-anahuac', 'tpwd-dove-1']);
    expect(ids({ species: ['waterfowl'], access: ['aph'] })).toEqual(['tpwd-711']);
    expect(ids({ county: 'Lee', species: ['dove'] })).toEqual(['tpwd-dove-1']);
    expect(ids({ ecoregion: 'Post Oak Savannah' })).toEqual(['tpwd-711']);
    expect(ids({ agencies: ['USACE', 'USFWS'] })).toEqual(['corps-whitney', 'usfws-anahuac']);
  });

  it('can show closed land when asked', () => {
    expect(ids({ statuses: ['closed'] })).toEqual(['nps-closed']);
  });

  it('filters by size', () => {
    expect(ids({ minAcres: 5000 })).toEqual(['corps-whitney', 'usfws-anahuac']);
  });

  it('matches every search word against name, unit, county and agency, ignoring accents and case', () => {
    expect(ids({ q: 'somerville' })).toEqual(['tpwd-711']);
    expect(ids({ q: 'unit 711' })).toEqual(['tpwd-711']);
    expect(ids({ q: 'bosque county' })).toEqual(['corps-whitney']);
    expect(ids({ q: 'army corps' })).toEqual(['corps-whitney']);
    expect(ids({ q: 'cafe' })).toEqual(['tpwd-dove-1']);
    expect(ids({ q: 'lee dove' })).toEqual(['tpwd-dove-1']);
    expect(ids({ q: 'whitney deer-camp' })).toEqual([]);
  });

  it('sorts by name and size', () => {
    expect(ids({}, null, 'name')).toEqual(['usfws-anahuac', 'tpwd-dove-1', 'corps-whitney', 'tpwd-711']);
    expect(ids({}, null, 'acres')).toEqual(['usfws-anahuac', 'corps-whitney', 'tpwd-711', 'tpwd-dove-1']);
  });

  it('sorts by distance by default when an origin is set, and applies the radius', () => {
    const origin: Origin = { lngLat: [-96.6, 30.3], label: 'Somerville', source: 'search' };
    const all = applyFilters(index, DEFAULT_FILTERS, origin);
    expect(all.map((r) => r.land.properties.id)).toEqual(['tpwd-711', 'tpwd-dove-1', 'corps-whitney', 'usfws-anahuac']);
    expect(all[0].distance).toBe(0);
    expect(all[1].distance).toBeGreaterThan(10);
    expect(ids({ radius: 50 }, origin)).toEqual(['tpwd-711', 'tpwd-dove-1']);
    // Without an origin the radius does nothing.
    expect(ids({ radius: 50 })).toHaveLength(4);
  });
});

describe('method filter', () => {
  it('finds land where some game may be taken with the method', () => {
    expect(ids({ methods: ['rifle'] })).toEqual(['tpwd-711', 'corps-whitney']);
    // Lands without a method table never match a method.
    expect(ids({ methods: ['shotgun'] })).toEqual(['tpwd-711', 'corps-whitney', 'tpwd-dove-1']);
  });

  it('pairs the method with the chosen game', () => {
    // Deer at Somerville are archery only; rifles there are for hogs.
    expect(ids({ species: ['deer'], methods: ['rifle'] })).toEqual(['corps-whitney']);
    expect(ids({ species: ['deer'], methods: ['archery'] })).toEqual(['tpwd-711', 'corps-whitney']);
    expect(ids({ species: ['deer', 'hog'], methods: ['rifle'] })).toEqual(['tpwd-711', 'corps-whitney']);
    expect(ids({ species: ['dove'], methods: ['archery'] })).toEqual(['corps-whitney']);
  });

  it('counts game for the chosen method and methods for the chosen game', () => {
    const sp = facetCounts(index, { ...DEFAULT_FILTERS, methods: ['rifle'] }, 'species', null);
    expect(Object.fromEntries(sp)).toEqual({ deer: 1, hog: 1 });
    const me = facetCounts(index, { ...DEFAULT_FILTERS, species: ['deer'] }, 'methods', null);
    expect(Object.fromEntries(me)).toEqual({ rifle: 1, shotgun: 1, muzzleloader: 1, archery: 2 });
    expect(activeFilterCount({ ...DEFAULT_FILTERS, methods: ['archery'] })).toBe(1);
  });
});

describe('facetCounts', () => {
  it('counts each option given every other filter', () => {
    const f: Filters = { ...DEFAULT_FILTERS, categories: ['phl'], species: ['dove'] };
    // Category counts ignore the category filter but respect the species filter.
    const cats = facetCounts(index, f, 'categories', null);
    expect(Object.fromEntries(cats)).toEqual({ corps: 1, dove: 1 });
    // Species counts ignore the species filter but respect the category filter.
    const sp = facetCounts(index, f, 'species', null);
    expect(Object.fromEntries(sp)).toEqual({ deer: 1, hog: 1, waterfowl: 1 });
  });

  it('respects the distance radius', () => {
    const origin: Origin = { lngLat: [-96.6, 30.3], label: 'Somerville', source: 'search' };
    const cats = facetCounts(index, { ...DEFAULT_FILTERS, radius: 50 }, 'categories', origin);
    expect(Object.fromEntries(cats)).toEqual({ phl: 1, dove: 1 });
  });
});

describe('activeFilterCount and toggle', () => {
  it('counts only filters that differ from the defaults', () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, q: '  ' })).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, statuses: ['unknown', 'open', 'limited'] })).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, q: 'x', species: ['deer'], radius: 25, statuses: ['open'] })).toBe(4);
  });

  it('adds or removes a value', () => {
    expect(toggle(['a', 'b'], 'b')).toEqual(['a']);
    expect(toggle(['a'], 'b')).toEqual(['a', 'b']);
  });
});

describe('URL hash', () => {
  const state = (s: Partial<UrlState> = {}, f: Partial<Filters> = {}): UrlState => ({
    filters: { ...DEFAULT_FILTERS, ...f },
    sort: 'default',
    land: null,
    tab: null,
    basemap: null,
    layers: null,
    ...s,
  });

  it('is empty for the default state', () => {
    expect(buildHash(state())).toBe('');
    expect(parseHash('')).toEqual(state());
  });

  it('round-trips every field', () => {
    const s = state(
      { sort: 'acres', land: 'tpwd-711', tab: 'weather', basemap: 'topo', layers: ['details', 'zones:duck'] },
      {
        q: 'post oak',
        categories: ['wma', 'corps'],
        access: ['aph'],
        species: ['deer', 'hog'],
        methods: ['archery', 'airgun'],
        statuses: ['open', 'closed'],
        agencies: ['USACE'],
        county: 'Lee',
        ecoregion: 'Post Oak Savannah',
        minAcres: 1000,
        radius: 50,
      },
    );
    const hash = buildHash(s);
    expect(hash).toContain('cat=wma,corps');
    expect(parseHash(hash)).toEqual(s);
  });

  it('drops unknown values instead of failing', () => {
    const s = parseHash('#cat=wma,bogus&sp=unicorn&st=open&min=-5&r=abc&sort=sideways');
    expect(s.filters.categories).toEqual(['wma']);
    expect(s.filters.species).toEqual([]);
    expect(s.filters.statuses).toEqual(['open']);
    expect(s.filters.minAcres).toBe(0);
    expect(s.filters.radius).toBe(0);
    expect(s.sort).toBe('default');
  });

  it('only writes the tab when a land is open and the tab is not the first one', () => {
    expect(buildHash(state({ tab: 'weather' }))).toBe('');
    expect(buildHash(state({ land: 'x', tab: 'overview' }))).toBe('#land=x');
  });
});
