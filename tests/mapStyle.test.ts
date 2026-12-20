import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { StyleSpecification } from 'maplibre-gl';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { niceTicks } from '../src/components/charts/LineChart.tsx';
import { composeStyle, DEFAULT_OVERLAYS, overlaysFromList, overlaysToList, type OverlayState, type StyleContext } from '../src/lib/mapStyle.ts';

const base: StyleSpecification = {
  version: 8,
  sources: { osm: { type: 'vector', url: 'https://example.com/tiles.json' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#fff' } },
    { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#9cf' } },
    { id: 'place-label', type: 'symbol', source: 'osm', 'source-layer': 'place', layout: { 'text-field': ['get', 'name'] } },
  ],
};

const allOn: OverlayState = {
  details: true,
  zones: 'duck',
  counties: true,
  ecoregions: true,
  boatRamps: true,
  cwd: true,
  mvum: true,
  radar: true,
  drought: true,
  landcover: true,
  hydro: true,
  pressure: true,
};

const ctx = (c: Partial<StyleContext> = {}): StyleContext => ({
  theme: 'light',
  overlays: DEFAULT_OVERLAYS,
  visibleIds: null,
  selectedId: null,
  hoverId: null,
  centersUrl: 'blob:http://localhost/centers',
  detailsActive: false,
  origin: null,
  ...c,
});

const ids = (s: StyleSpecification) => s.layers.map((l) => l.id);

beforeAll(() => {
  // dataUrl() resolves data files against the page URL.
  vi.stubGlobal('window', { location: { href: 'http://localhost:5173/' } });
});

describe('forest roads', () => {
  it('draws open and seasonally closed routes as separate layers', () => {
    const style = composeStyle(base, ctx({ overlays: { ...DEFAULT_OVERLAYS, mvum: true }, today: 1215 }));
    expect(ids(style)).toEqual(expect.arrayContaining(['app-mvum-casing', 'app-mvum-open', 'app-mvum-closed']));
    const closed = style.layers.find((l) => l.id === 'app-mvum-closed');
    expect(closed?.type === 'line' && closed.paint?.['line-dasharray']).toBeTruthy();
    expect(ids(composeStyle(base, ctx()))).not.toContain('app-mvum-open');
  });

  it('keeps the overlay in the URL list', () => {
    expect(overlaysFromList(overlaysToList({ ...DEFAULT_OVERLAYS, mvum: true })).mvum).toBe(true);
  });
});

describe('hunting pressure coloring', () => {
  it('colors lands and markers by pressure level, and back by access when off', () => {
    const fill = (o: OverlayState) => composeStyle(base, ctx({ overlays: o })).layers.find((l) => l.id === 'app-lands-fill');
    const on = fill({ ...DEFAULT_OVERLAYS, pressure: true });
    expect(JSON.stringify(on?.type === 'fill' && on.paint?.['fill-color'])).toContain('pressureLevel');
    const off = fill(DEFAULT_OVERLAYS);
    expect(JSON.stringify(off?.type === 'fill' && off.paint?.['fill-color'])).not.toContain('pressureLevel');
    const centers = composeStyle(base, ctx({ overlays: { ...DEFAULT_OVERLAYS, pressure: true } })).layers.find((l) => l.id === 'app-centers');
    expect(JSON.stringify(centers?.type === 'circle' && centers.paint?.['circle-color'])).toContain('pressureLevel');
  });

  it('keeps the choice in the URL list', () => {
    expect(overlaysToList({ ...DEFAULT_OVERLAYS, pressure: true })).toContain('pressure');
    expect(overlaysFromList(overlaysToList({ ...DEFAULT_OVERLAYS, pressure: true })).pressure).toBe(true);
  });
});

describe('composeStyle', () => {
  it('produces a valid style in every state', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const c of [
        ctx({ theme }),
        ctx({ theme, overlays: allOn, detailsActive: true, visibleIds: ['tpwd-711'], selectedId: 'tpwd-711', hoverId: 'corps-whitney', origin: [-97, 31] }),
        ctx({ theme, overlays: overlaysFromList([]), visibleIds: [] }),
      ]) {
        const errors = validateStyleMin(composeStyle(base, c));
        expect(errors.map((e) => e.message)).toEqual([]);
      }
    }
  });

  it('draws land fills under basemap labels and markers and labels over them', () => {
    const order = ids(composeStyle(base, ctx()));
    const at = (id: string) => order.indexOf(id);
    expect(at('water')).toBeLessThan(at('app-lands-fill'));
    expect(at('app-lands-fill')).toBeLessThan(at('place-label'));
    expect(at('place-label')).toBeLessThan(at('app-centers'));
    expect(order.at(-1)).toBe('app-labels');
    expect(order.filter((id) => !base.layers.some((l) => l.id === id)).every((id) => id.startsWith('app-'))).toBe(true);
  });

  it('adds overlay layers only when they are switched on', () => {
    const off = ids(composeStyle(base, ctx()));
    const on = ids(composeStyle(base, ctx({ overlays: allOn, detailsActive: true, origin: [-97, 31] })));
    for (const id of ['app-radar', 'app-drought', 'app-counties-line', 'app-zones-line', 'app-ramps', 'app-cwd', 'app-origin', 'app-detail-points']) {
      expect(off).not.toContain(id);
      expect(on).toContain(id);
    }
  });

  it('waits for the zoom level before drawing unit details', () => {
    expect(ids(composeStyle(base, ctx({ detailsActive: false })))).not.toContain('app-detail-points');
    expect(ids(composeStyle(base, ctx({ detailsActive: true })))).toContain('app-detail-points');
  });

  it('filters lands to the visible ids', () => {
    const style = composeStyle(base, ctx({ visibleIds: ['a', 'b'] }));
    const fill = style.layers.find((l) => l.id === 'app-lands-fill');
    expect(JSON.stringify(fill && 'filter' in fill ? fill.filter : null)).toContain('["literal",["a","b"]]');
    const all = composeStyle(base, ctx());
    const fillAll = all.layers.find((l) => l.id === 'app-lands-fill');
    expect(JSON.stringify(fillAll && 'filter' in fillAll ? fillAll.filter : null)).not.toContain('literal');
  });

  it('keeps the basemap glyphs, or supplies them', () => {
    expect(composeStyle(base, ctx()).glyphs).toMatch(/^https:\/\//);
    expect(composeStyle({ ...base, glyphs: 'https://example.com/{fontstack}/{range}.pbf' }, ctx()).glyphs).toBe('https://example.com/{fontstack}/{range}.pbf');
  });
});

describe('overlay list encoding', () => {
  it('round-trips through the URL list', () => {
    expect(overlaysToList(DEFAULT_OVERLAYS)).toEqual(['details']);
    expect(overlaysFromList(overlaysToList(allOn))).toEqual(allOn);
    expect(overlaysFromList(null)).toEqual(DEFAULT_OVERLAYS);
    expect(overlaysFromList([])).toEqual({ ...DEFAULT_OVERLAYS, details: false });
  });

  it('ignores unknown entries', () => {
    expect(overlaysFromList(['radar', 'lasers', 'zones:moose'])).toEqual({ ...DEFAULT_OVERLAYS, details: false, radar: true });
  });
});

describe('niceTicks', () => {
  it('picks round steps that cover the range', () => {
    expect(niceTicks(0, 100)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(3, 97)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(5, 5)).toEqual([4, 4.5, 5, 5.5, 6]);
    expect(niceTicks(NaN, 3)).toEqual([0, 1]);
    const p = niceTicks(29.93, 30.38);
    expect(p[0]).toBeLessThanOrEqual(29.93);
    expect(p.at(-1)).toBeGreaterThanOrEqual(30.38);
    expect(p.length).toBeGreaterThanOrEqual(4);
    expect(p.length).toBeLessThanOrEqual(7);
  });
});
