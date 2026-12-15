import type { MultiPolygon, Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import { bboxAround, containsPoint, distanceToGeometry, haversineMiles, texasTimeZone } from '../src/lib/geo.ts';
import { square } from './fixtures.ts';

const austin: [number, number] = [-97.7431, 30.2672];
const dallas: [number, number] = [-96.797, 32.7767];

// A 0.2° square with a 0.1° hole (a private inholding) in the middle.
const withHole: Polygon = { type: 'Polygon', coordinates: [square(-97, 31, 0.1), square(-97, 31, 0.05)] };
const twoParts: MultiPolygon = { type: 'MultiPolygon', coordinates: [[square(-97, 31, 0.1)], [square(-96, 31, 0.1)]] };

describe('haversineMiles', () => {
  it('measures great-circle distance', () => {
    const d = haversineMiles(austin, dallas);
    expect(d).toBeGreaterThan(178);
    expect(d).toBeLessThan(186);
    expect(haversineMiles(austin, austin)).toBe(0);
  });
});

describe('containsPoint', () => {
  it('handles holes and multipolygons', () => {
    expect(containsPoint(withHole, [-97.08, 31])).toBe(true);
    expect(containsPoint(withHole, [-97, 31])).toBe(false); // in the hole
    expect(containsPoint(withHole, [-97.2, 31])).toBe(false);
    expect(containsPoint(twoParts, [-96, 31])).toBe(true);
    expect(containsPoint(twoParts, [-96.5, 31])).toBe(false);
    expect(containsPoint({ type: 'Point', coordinates: [-97, 31] }, [-97, 31])).toBe(false);
  });
});

describe('distanceToGeometry', () => {
  it('is zero inside, with or without a bbox', () => {
    expect(distanceToGeometry([-97.08, 31], withHole)).toBe(0);
    expect(distanceToGeometry([-97.08, 31], withHole, [-97.1, 30.9, -96.9, 31.1])).toBe(0);
  });

  it('measures to the nearest edge from outside', () => {
    // 0.1° of longitude east of the square at 31°N is about 5.9 miles.
    const d = distanceToGeometry([-96.8, 31], withHole);
    expect(d).toBeGreaterThan(5.7);
    expect(d).toBeLessThan(6.1);
    // The nearer part of a multipolygon wins (the eastern square, not the western one 41 miles off).
    const m = distanceToGeometry([-96.2, 31], twoParts);
    expect(m).toBeGreaterThan(5.7);
    expect(m).toBeLessThan(6.1);
  });

  it('measures to the hole edge from inside a hole', () => {
    // From the middle of the hole the nearest public edge is 0.05° away, not 0.1°.
    const d = distanceToGeometry([-97, 31], withHole);
    expect(d).toBeGreaterThan(2.8);
    expect(d).toBeLessThan(3.5);
  });

  it('uses straight-line distance for points and ignores other geometry types', () => {
    expect(distanceToGeometry(austin, { type: 'Point', coordinates: dallas })).toBeCloseTo(haversineMiles(austin, dallas), 6);
    expect(distanceToGeometry(austin, { type: 'LineString', coordinates: [austin, dallas] })).toBe(Infinity);
  });
});

describe('bboxAround and texasTimeZone', () => {
  it('pads a point by miles', () => {
    const [w, s, e, n] = bboxAround([-97, 31], 69);
    expect(n - s).toBeCloseTo(2, 1);
    expect(e - w).toBeGreaterThan(n - s); // longitude degrees are shorter
  });

  it('puts El Paso and Hudspeth counties on Mountain Time', () => {
    expect(texasTimeZone([-106.44, 31.76])).toBe('America/Denver'); // El Paso
    expect(texasTimeZone([-105.3, 31.2])).toBe('America/Denver'); // Hudspeth County
    expect(texasTimeZone([-104.5, 31.4])).toBe('America/Chicago'); // Culberson County
    expect(texasTimeZone(austin)).toBe('America/Chicago');
  });
});
