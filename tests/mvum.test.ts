import { describe, expect, it } from 'vitest';
import { expression } from '@maplibre/maplibre-gl-style-spec';
import { describeRoute } from '../src/components/MapView.tsx';
import { isOpenOn, isYearlong, mmddInTexas, openOnExpr, openText } from '../src/lib/mvum.ts';

const fall = { s1: 901, e1: 215 }; // Sep 1 – Feb 15, across the new year
const summer = { s1: 315, e1: 915 };
const two = { s1: 101, e1: 331, s2: 1001, e2: 1231 };

describe('open dates', () => {
  it('handles periods that cross the new year', () => {
    expect(isOpenOn(fall, 1215)).toBe(true);
    expect(isOpenOn(fall, 101)).toBe(true);
    expect(isOpenOn(fall, 215)).toBe(true);
    expect(isOpenOn(fall, 216)).toBe(false);
    expect(isOpenOn(fall, 831)).toBe(false);
    expect(isOpenOn(summer, 1215)).toBe(false);
    expect(isOpenOn(summer, 704)).toBe(true);
    expect(isOpenOn(two, 1015)).toBe(true);
    expect(isOpenOn(two, 615)).toBe(false);
  });

  it('describes the dates', () => {
    expect(openText({ s1: 101, e1: 1231 })).toBe('All year');
    expect(isYearlong({ s1: 101, e1: 1231 })).toBe(true);
    expect(openText(fall)).toBe('Sep 1 – Feb 15');
    expect(openText(two)).toBe('Jan 1 – Mar 31 and Oct 1 – Dec 31');
  });

  it('gives today in Texas as month and day', () => {
    // 2 a.m. UTC on Dec 16 is still Dec 15 in Texas.
    expect(mmddInTexas(new Date(Date.UTC(2026, 11, 16, 2)))).toBe(1215);
    expect(mmddInTexas(new Date(Date.UTC(2026, 6, 4, 18)))).toBe(704);
  });
});

describe('openOnExpr', () => {
  it('agrees with isOpenOn for every kind of route', () => {
    for (const day of [101, 215, 216, 704, 901, 1015, 1215, 1231]) {
      const compiled = expression.createExpression(openOnExpr(day), 'layers[0].filter');
      expect(compiled.result, String(day)).toBe('success');
      if (compiled.result !== 'success') continue;
      for (const props of [fall, summer, two, { s1: 101, e1: 1231 }]) {
        const value = compiled.value.evaluate({ zoom: 10 }, { type: 'LineString', properties: props } as never);
        expect(value, `${day} ${JSON.stringify(props)}`).toBe(isOpenOn(props, day));
      }
    }
  });
});

describe('describeRoute', () => {
  it('says whether a road is open today and for which vehicles', () => {
    const road = { num: '209B', name: 'Hasan', kind: 'road' as const, vehicles: 'highway' as const, s1: 901, e1: 215, surface: 'gravel', highClearance: true, district: 'Sam Houston' };
    expect(describeRoute(road, 1215)).toEqual({
      title: 'Forest road 209B · Hasan',
      lines: ['Open today · open Sep 1 – Feb 15', 'Highway-legal vehicles only', 'Gravel, high-clearance vehicles', 'Sam Houston Ranger District'],
    });
    expect(describeRoute(road, 704).lines[0]).toBe('Closed today · open Sep 1 – Feb 15');
    const trail = { num: '1', kind: 'trail' as const, vehicles: 'ohv' as const, s1: 101, e1: 1231, district: 'Caddo - Lyndon B. Johnson National Grasslands' };
    expect(describeRoute(trail, 704)).toEqual({
      title: 'Trail 1',
      lines: ['Open today · open all year', 'Off-highway vehicles 50 inches wide or less', '', 'Caddo - Lyndon B. Johnson National Grasslands'],
    });
  });
});
