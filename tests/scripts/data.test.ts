/**
 * Checks the committed data in public/data: the app reads these files as-is,
 * so a pipeline change that breaks their shape should fail here first.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { containsPoint } from '../../src/lib/geo.ts';
import {
  AGENCY_LABELS,
  CATEGORY_LABELS,
  METHODS,
  SPECIES_LABELS,
  type CropsFile,
  type DataMeta,
  type DetailProps,
  type DrawnHuntsFile,
  type LandCollection,
  type MvumProps,
  type TidesFile,
} from '../../src/types.ts';

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8')) as T;

const lands = read<LandCollection>('lands.geojson');
const meta = read<DataMeta>('meta.json');
const details = read<{ features: { properties: DetailProps }[] }>('details.geojson');
const drawn = read<DrawnHuntsFile>('drawn-hunts.json');
const crops = read<CropsFile>('crops.json');
const tides = read<TidesFile>('tides.json');
const mvum = read<{ features: { geometry: { type: string; coordinates: unknown }; properties: MvumProps }[] }>('overlays/mvum.geojson');
const TEXAS = [-107, 25.5, -93, 37]; // generous outline of Texas plus border lakes

describe('lands.geojson', () => {
  it('has every land type the filters offer', () => {
    expect(lands.features.length).toBeGreaterThan(200);
    const categories = new Set(lands.features.map((f) => f.properties.category));
    for (const c of Object.keys(CATEGORY_LABELS)) expect(categories, c).toContain(c);
  });

  it('uses unique ids and known codes', () => {
    const ids = lands.features.map((f) => f.properties.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { properties: p } of lands.features) {
      expect(Object.keys(CATEGORY_LABELS), p.id).toContain(p.category);
      expect(['open', 'limited', 'closed', 'unknown'], p.id).toContain(p.status);
      for (const a of p.access) expect(['license', 'aph', 'permit', 'draw', 'military'], p.id).toContain(a);
      for (const s of p.species) expect(Object.keys(SPECIES_LABELS), p.id).toContain(s);
      for (const a of p.agencies) expect(Object.keys(AGENCY_LABELS), p.id).toContain(a);
      expect(p.name.trim().length, p.id).toBeGreaterThan(0);
      expect(p.counties.length, p.id).toBeGreaterThan(0);
      if (p.acres != null) expect(p.acres, p.id).toBeGreaterThan(0);
      for (const l of p.links) expect(l.url, p.id).toMatch(/^https?:\/\//);
    }
  });

  it('has sane geometry: a bbox in Texas with the label point inside the land', () => {
    for (const f of lands.features) {
      const p = f.properties;
      const [w, s, e, n] = p.bbox;
      expect(w <= e && s <= n, p.id).toBe(true);
      expect(w >= TEXAS[0] && s >= TEXAS[1] && e <= TEXAS[2] && n <= TEXAS[3], `${p.id} bbox ${p.bbox}`).toBe(true);
      const [x, y] = p.center;
      expect(x >= w && x <= e && y >= s && y <= n, `${p.id} center outside bbox`).toBe(true);
      if (f.geometry.type === 'Point') {
        expect(p.approximate, `${p.id} point without the approximate flag`).toBe(true);
      } else {
        expect(['Polygon', 'MultiPolygon']).toContain(f.geometry.type);
        expect(containsPoint(f.geometry, p.center), `${p.id} center outside its polygon`).toBe(true);
      }
    }
  });

  it('has a method table for open land with game and none for closed land', () => {
    let open = 0;
    let withMeans = 0;
    for (const f of lands.features) {
      const p = f.properties;
      if (p.status === 'closed') expect(p.means, p.id).toBeUndefined();
      for (const e of p.means ?? []) {
        expect(SPECIES_LABELS[e.sp], p.id).toBeDefined();
        expect(e.m.length, p.id).toBeGreaterThan(0);
        for (const m of e.m) expect(METHODS, p.id).toContain(m);
        expect(['area', 'drawn', 'state'], p.id).toContain(e.basis);
      }
      if (p.status === 'open' && p.species.length) {
        open++;
        if (p.means?.length) withMeans++;
      }
    }
    expect(withMeans).toBe(open);
    // Rifles are never listed for doves, ducks or other migratory birds.
    const birds = lands.features.flatMap((f) => f.properties.means ?? []).filter((e) => ['dove', 'waterfowl', 'migratory'].includes(e.sp));
    expect(birds.length).toBeGreaterThan(100);
    expect(birds.some((e) => e.m.includes('rifle'))).toBe(false);
  });

  it('has local demand for walk-in places and no pressure on closed land', () => {
    let open = 0;
    let withDemand = 0;
    for (const f of lands.features) {
      const p = f.properties;
      const d = p.pressure?.demand;
      if (p.status === 'closed') expect(p.pressure, p.id).toBeUndefined();
      if (p.status === 'open') {
        open++;
        if (d) withDemand++;
      }
      if (d) {
        expect(d.rank, p.id).toBeGreaterThanOrEqual(0);
        expect(d.rank, p.id).toBeLessThanOrEqual(100);
        expect(d.acres, p.id).toBeGreaterThan(0);
      }
    }
    expect(withDemand / open).toBeGreaterThan(0.95);
    // Every federal unit with a reported count has it.
    expect(lands.features.filter((f) => f.properties.pressure?.visits?.scope === 'unit').length).toBeGreaterThanOrEqual(19);
  });

  it('matches the counts in meta.json', () => {
    const sum = (prefix: string) =>
      Object.entries(meta.counts)
        .filter(([k]) => k.startsWith(prefix))
        .reduce((total, [, v]) => total + v, 0);
    expect(meta.counts.total).toBe(lands.features.length);
    expect(sum('category:')).toBe(lands.features.length);
    expect(sum('status:')).toBe(lands.features.length);
    expect(meta.counts.details).toBe(details.features.length);
    expect(meta.season).toMatch(/^\d{4}-\d{2}$/);
    expect(meta.sources.length).toBeGreaterThan(5);
  });
});

describe('details.geojson', () => {
  it('ties unit details to lands that exist', () => {
    const ids = new Set(lands.features.map((f) => f.properties.id));
    expect(details.features.length).toBeGreaterThan(0);
    for (const { properties: d } of details.features) {
      expect(['area', 'facility', 'route']).toContain(d.group);
      expect(d.kind.length).toBeGreaterThan(0);
      if (d.landId) expect(ids.has(d.landId), d.landId).toBe(true);
    }
  });
});

describe('drawn-hunts.json', () => {
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const linked = new Map<string, string[]>();
  for (const { properties: p } of lands.features) for (const c of p.drawn ?? []) linked.set(c, [...(linked.get(c) ?? []), p.id]);

  it('links every hunt area to a land and every land code to an area', () => {
    const codes = Object.keys(drawn.areas);
    expect(codes.length).toBeGreaterThan(100);
    for (const c of codes) expect(linked.has(c), `area ${c} ${drawn.areas[c].name} has no land`).toBe(true);
    for (const c of linked.keys()) expect(drawn.areas[c], `land code ${c}`).toBeDefined();
    expect(meta.counts.drawnAreas).toBe(codes.length);
  });

  it('marks every land with drawn hunts as open to drawn hunts', () => {
    for (const { properties: p } of lands.features) {
      if (!p.drawn?.length) continue;
      expect(p.access, p.id).toContain('draw');
      expect(['open', 'limited'], p.id).toContain(p.status);
    }
  });

  it('has well-formed hunts', () => {
    let hunts = 0;
    for (const a of Object.values(drawn.areas)) {
      expect(a.url, a.code).toMatch(/^https:\/\/tpwd\.texas\.gov\//);
      for (const h of a.hunts) {
        hunts++;
        expect(h.title, `${a.code} ${h.code}`).toBeTruthy();
        for (const [start, end] of h.dates) {
          expect(start, `${a.code} ${h.code}`).toMatch(ISO);
          expect(end >= start, `${a.code} ${h.code} ${start}–${end}`).toBe(true);
        }
        if (h.deadline) expect(h.deadline).toMatch(ISO);
        if (h.brochure) expect(h.brochure).toMatch(/^https:\/\/([a-z0-9-]+\.)*texas\.gov\//);
        if (h.lastYear?.success != null) expect(h.lastYear.success).toBeLessThanOrEqual(100);
      }
      for (const s of a.history ?? []) {
        expect(s.season, a.code).toMatch(/^\d{4}-\d{2}$/);
        expect(s.successful, `${a.code} ${s.season}`).toBeLessThanOrEqual(s.hunters);
        for (const k of Object.keys(s.harvest)) expect(Object.keys(SPECIES_LABELS), a.code).toContain(k);
      }
    }
    expect(meta.counts.drawnHunts).toBe(hunts);
  });
});

describe('crops.json', () => {
  const ids = new Map(lands.features.map((f) => [f.properties.id, f.properties]));

  it('covers most lands, never a withheld location', () => {
    const entries = Object.entries(crops.lands);
    expect(entries.length).toBeGreaterThan(250);
    for (const [id] of entries) {
      expect(ids.has(id), id).toBe(true);
      expect(ids.get(id)?.locationWithheld, id).toBeFalsy();
    }
  });

  it('has consistent acres', () => {
    for (const [id, a] of Object.entries(crops.lands)) {
      expect(a.cropAcres, id).toBeLessThanOrEqual(a.boxAcres);
      // A box at least 4 miles on a side is over 10,000 acres; on the Rio Grande the map
      // covers only the U.S. side, so allow less.
      expect(a.boxAcres, id).toBeGreaterThan(2_000);
      const listed = a.top.reduce((sum, [, acres]) => sum + acres, 0);
      expect(listed, id).toBeLessThanOrEqual(a.cropAcres + a.top.length);
      for (let i = 1; i < a.top.length; i++) expect(a.top[i][1], id).toBeLessThanOrEqual(a.top[i - 1][1]);
      for (const [name, acres] of a.top) {
        expect(name, id).toBeTruthy();
        expect(acres, `${id} ${name}`).toBeGreaterThanOrEqual(10);
      }
    }
  });
});

describe('tides.json', () => {
  const ids = new Map(lands.features.map((f) => [f.properties.id, f.properties]));

  it('lists stations near coastal lands', () => {
    expect(Object.keys(tides.lands).length).toBeGreaterThan(15);
    for (const [id, list] of Object.entries(tides.lands)) {
      expect(ids.has(id), id).toBe(true);
      expect(ids.get(id)?.category, id).not.toBe('dove');
      expect(list.length, id).toBeGreaterThan(0);
      expect(list.length, id).toBeLessThanOrEqual(3);
      for (let i = 0; i < list.length; i++) {
        const [station, miles] = list[i];
        expect(tides.stations[station], `${id} ${station}`).toBeTruthy();
        expect(miles, `${id} ${station}`).toBeLessThanOrEqual(10);
        if (i) expect(miles).toBeGreaterThanOrEqual(list[i - 1][1]);
      }
    }
  });

  it('has Texas coast stations with NOAA ids', () => {
    for (const s of Object.values(tides.stations)) {
      expect(s.id).toMatch(/^\d{7}$/);
      expect(s.name).toMatch(/[a-z]/);
      expect(s.lon).toBeGreaterThan(-98);
      expect(s.lon).toBeLessThan(-93.5);
      expect(s.lat).toBeGreaterThan(25.8);
      expect(s.lat).toBeLessThan(30.2);
    }
  });
});

describe('overlays/mvum.geojson', () => {
  const validDay = (v: number | undefined) => v != null && Math.floor(v / 100) >= 1 && Math.floor(v / 100) <= 12 && v % 100 >= 1 && v % 100 <= 31;

  it('has Texas forest roads and trails with open dates', () => {
    expect(mvum.features.length).toBeGreaterThan(500);
    expect(meta.counts.mvum).toBe(mvum.features.length);
    for (const f of mvum.features) {
      const p = f.properties;
      expect(['LineString', 'MultiLineString'], p.num).toContain(f.geometry.type);
      expect(['road', 'trail'], p.num).toContain(p.kind);
      expect(['highway', 'all', 'ohv'], p.num).toContain(p.vehicles);
      expect(validDay(p.s1) && validDay(p.e1), `${p.num} ${p.s1}-${p.e1}`).toBe(true);
      if (p.s2 != null) expect(validDay(p.s2) && validDay(p.e2), `${p.num} ${p.s2}-${p.e2}`).toBe(true);
      const first = (f.geometry.type === 'LineString' ? f.geometry.coordinates : (f.geometry.coordinates as number[][][])[0]) as number[][];
      const [x, y] = first[0];
      expect(x >= TEXAS[0] && x <= TEXAS[2] && y >= TEXAS[1] && y <= TEXAS[3], p.num).toBe(true);
    }
  });

  it('includes seasonal roads', () => {
    expect(mvum.features.some((f) => !(f.properties.s1 === 101 && f.properties.e1 === 1231))).toBe(true);
  });
});
