import { describe, expect, it } from 'vitest';
import { stationMiles, stationsNear, texasStations, tidyStationName } from '../../scripts/build-data/sources/tides.ts';
import type { TideStation } from '../../src/types.ts';
import { land } from '../fixtures.ts';

const st = (id: string, lon: number, lat: number, extra: Partial<TideStation> = {}): TideStation => ({
  id,
  name: id,
  lat,
  lon,
  harmonic: true,
  measured: false,
  ...extra,
});

describe('texasStations', () => {
  it('keeps Texas stations and marks reference and measuring ones', () => {
    const list = texasStations(
      [
        { id: '8774230', name: 'Aransas Wildlife Refuge ', lat: 28.22834, lng: -96.795, state: 'TX', type: 'R' },
        { id: '8770557', name: 'Point Barrow, Trinity Bay', lat: 29.74, lng: -94.8317, state: 'TX', type: 'S' },
        { id: '8760922', name: 'Pilots Station East', lat: 28.93, lng: -89.4, state: 'LA', type: 'R' },
        { id: 'bad', name: 'No id', lat: 29, lng: -95, state: 'TX', type: 'R' },
      ],
      [{ id: '8774230', name: 'Aransas Wildlife Refuge', lat: 28.23, lng: -96.8, state: 'TX' }],
    );
    expect(list).toEqual([
      { id: '8770557', name: 'Point Barrow, Trinity Bay', lat: 29.74, lon: -94.8317, harmonic: false, measured: false },
      { id: '8774230', name: 'Aransas Wildlife Refuge', lat: 28.2283, lon: -96.795, harmonic: true, measured: true },
    ]);
  });
});

describe('tidyStationName', () => {
  it('fixes names NOAA lists in capitals and leaves the rest', () => {
    expect(tidyStationName("PORT O'CONNOR, MATAGORDA BAY")).toBe("Port O'Connor, Matagorda Bay");
    expect(tidyStationName('High Island, ICWW')).toBe('High Island, ICWW');
    expect(tidyStationName('  Rainbow   Bridge ')).toBe('Rainbow Bridge');
  });
});

describe('stations near lands', () => {
  const marsh = land({ id: 'marsh', center: [-94.5, 29.6] });

  it('measures to the boundary, and is zero inside', () => {
    expect(stationMiles(marsh, st('in', -94.5, 29.6))).toBe(0);
    // 0.1° of latitude past the edge is about 6.9 miles.
    expect(stationMiles(marsh, st('north', -94.5, 29.8))).toBeCloseTo(6.9, 0);
  });

  it('lists up to three stations within 10 miles, nearest first, and skips withheld locations', () => {
    const stations = [
      st('far', -94.5, 30.2),
      st('b', -94.5, 29.8),
      st('a', -94.5, 29.6),
      st('c', -94.35, 29.6),
      st('d', -94.25, 29.6),
    ];
    const hidden = land({ id: 'ranch', center: [-94.5, 29.6], locationWithheld: true });
    const dove = land({ id: 'dove-field', center: [-94.5, 29.6], category: 'dove' });
    const out = stationsNear([marsh, hidden, dove, land({ id: 'inland', center: [-97, 31] })], stations);
    expect(Object.keys(out)).toEqual(['marsh']);
    expect(out.marsh.map(([id]) => id)).toEqual(['a', 'c', 'b']);
    expect(out.marsh[0][1]).toBe(0);
  });
});
