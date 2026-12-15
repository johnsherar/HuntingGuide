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
  SPECIES_LABELS,
  type DataMeta,
  type DetailProps,
  type DrawnHuntsFile,
  type LandCollection,
} from '../../src/types.ts';

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8')) as T;

const lands = read<LandCollection>('lands.geojson');
const meta = read<DataMeta>('meta.json');
const details = read<{ features: { properties: DetailProps }[] }>('details.geojson');
const drawn = read<DrawnHuntsFile>('drawn-hunts.json');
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
