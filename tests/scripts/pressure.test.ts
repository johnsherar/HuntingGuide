import { describe, expect, it } from 'vitest';
import { boxGap, computePressure, milesToBox, parseTracts, walkIn, type Tract } from '../../scripts/build-data/sources/pressure.ts';
import type { DrawnHuntsFile } from '../../src/types.ts';
import { land } from '../fixtures.ts';

describe('distances', () => {
  it('measures miles from a point to a box, 0 inside', () => {
    expect(milesToBox(-97, 31, [-97.5, 30.5, -96.5, 31.5])).toBe(0);
    // One degree of latitude is about 69 miles.
    expect(milesToBox(-97, 32, [-97.5, 30.5, -96.5, 31])).toBeCloseTo(69, 0);
  });

  it('measures the gap between boxes, 0 when they overlap', () => {
    expect(boxGap([-98, 30, -97, 31], [-97.5, 30.5, -96, 32])).toBe(0);
    expect(boxGap([-98, 30, -97, 30.5], [-98, 31.5, -97, 32])).toBeCloseTo(69, 0);
  });
});

describe('parseTracts', () => {
  it('reads the census population-center file', () => {
    const csv = '﻿STATEFP,COUNTYFP,TRACTCE,POPULATION,LATITUDE,LONGITUDE\r\n48,001,950100,4641,+31.995087,-095.531864\r\n';
    expect(parseTracts(csv)).toEqual([{ pop: 4641, lat: 31.995087, lon: -95.531864 }]);
  });
});

describe('computePressure', () => {
  // A city next to a small WMA, and a big WMA far away from everyone.
  const near = land({ id: 'near', center: [-97, 31], acres: 1000 });
  const far = land({ id: 'far', center: [-103, 31], acres: 100000 });
  const lake = land({ id: 'corps-x', category: 'corps', center: [-97.3, 31], acres: 20000, huntAcres: 2000 });
  const drawOnly = land({ id: 'draw', status: 'limited', drawn: ['AA'], center: [-97.1, 31.1], acres: 5000 });
  const closed = land({ id: 'closed', status: 'closed', center: [-97, 31.2], acres: 9000 });
  const tracts: Tract[] = [
    { pop: 1_000_000, lon: -97, lat: 31.3 },
    { pop: 5_000, lon: -103, lat: 31.2 },
  ];
  const drawn: DrawnHuntsFile = {
    season: '2026-27',
    retrieved: '',
    areas: {
      AA: { code: 'AA', name: 'A', url: '', hunts: [], history: [{ season: '2025-26', hunts: 4, hunters: 40, successful: 10, harvest: {} }] },
    },
  };
  const out = computePressure([near, far, lake, drawOnly, closed], tracts, drawn);

  it('divides nearby people by nearby walk-in acres, using Corps hunt acres', () => {
    // near: 1,000,000 people; acres within 60 miles = 1,000 + 2,000 (the lake's huntable acres).
    expect(out.get('near')?.demand).toMatchObject({ people: 1_000_000, acres: 3000, perAcre: 333.3 });
    expect(out.get('far')?.demand).toMatchObject({ people: 5000, acres: 100000, perAcre: 0.1 });
    expect(out.get('far')!.demand!.rank).toBeLessThan(out.get('near')!.demand!.rank);
  });

  it('leaves drawn-only and closed land out of local demand', () => {
    expect(walkIn(drawOnly.properties)).toBe(false);
    expect(out.get('draw')?.demand).toBeUndefined();
    expect(out.get('closed')).toBeUndefined();
  });

  it('adds last season’s drawn hunters', () => {
    expect(out.get('draw')?.drawn).toEqual({ season: '2025-26', hunters: 40, hunts: 4, acres: 5000 });
  });
});
