import * as SunCalc from 'suncalc';
import { describe, expect, it } from 'vitest';
import { dayAstro, localMidnight, moonPhaseName, moonRiseSet, moonTransits, zoneOffsetMinutes } from '../src/lib/astro.ts';

const austin: [number, number] = [-97.7431, 30.2672];
const MIN = 60_000;
const HOUR = 60 * MIN;

describe('localMidnight', () => {
  it('finds midnight in the zone, not in UTC', () => {
    // 9 PM CST on Dec 14 is already Dec 15 in UTC.
    const from = new Date('2026-12-15T03:00:00Z');
    expect(localMidnight('America/Chicago', 0, from).toISOString()).toBe('2026-12-14T06:00:00.000Z');
    expect(localMidnight('America/Chicago', 1, from).toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(localMidnight('America/Denver', 0, from).toISOString()).toBe('2026-12-14T07:00:00.000Z');
  });

  it('handles the start and end of daylight saving time', () => {
    const springForward = new Date('2026-03-08T18:00:00Z');
    expect(localMidnight('America/Chicago', 0, springForward).toISOString()).toBe('2026-03-08T06:00:00.000Z');
    expect(localMidnight('America/Chicago', 1, springForward).toISOString()).toBe('2026-03-09T05:00:00.000Z');
    const fallBack = new Date('2026-11-01T18:00:00Z');
    expect(localMidnight('America/Chicago', 0, fallBack).toISOString()).toBe('2026-11-01T05:00:00.000Z');
    expect(localMidnight('America/Chicago', 1, fallBack).toISOString()).toBe('2026-11-02T06:00:00.000Z');
  });

  it('crosses month and year ends', () => {
    const from = new Date('2026-12-31T20:00:00Z');
    expect(localMidnight('America/Chicago', 1, from).toISOString()).toBe('2027-01-01T06:00:00.000Z');
  });
});

describe('zoneOffsetMinutes', () => {
  it('reports standard and daylight offsets', () => {
    expect(zoneOffsetMinutes('America/Chicago', new Date('2026-01-15T12:00:00Z'))).toBe(-360);
    expect(zoneOffsetMinutes('America/Chicago', new Date('2026-07-15T12:00:00Z'))).toBe(-300);
    expect(zoneOffsetMinutes('America/Denver', new Date('2026-01-15T12:00:00Z'))).toBe(-420);
  });
});

describe('dayAstro', () => {
  const day = localMidnight('America/Chicago', 0, new Date('2026-06-21T17:00:00Z'));
  const a = dayAstro(day, austin);

  it('gives sunrise and sunset for the local day', () => {
    // Austin on the summer solstice: sunrise about 6:30 AM CDT, sunset about 8:36 PM CDT.
    expect(Math.abs(a.sunrise.getTime() - Date.parse('2026-06-21T11:30:00Z'))).toBeLessThan(6 * MIN);
    expect(Math.abs(a.sunset.getTime() - Date.parse('2026-06-22T01:36:00Z'))).toBeLessThan(6 * MIN);
  });

  it('sets legal shooting hours 30 minutes either side of the sun, with migratory birds ending at sunset', () => {
    expect(a.sunrise.getTime() - a.shootStart.getTime()).toBe(30 * MIN);
    expect(a.shootEnd.getTime() - a.sunset.getTime()).toBe(30 * MIN);
    expect(a.migratoryEnd.getTime()).toBe(a.sunset.getTime());
    expect(a.civilDawn.getTime()).toBeLessThan(a.sunrise.getTime());
    expect(a.civilDusk.getTime()).toBeGreaterThan(a.sunset.getTime());
  });

  it('lists solunar periods in order, inside the day, with a 0–4 rating', () => {
    expect(a.solunar.length).toBeGreaterThan(0);
    for (let i = 1; i < a.solunar.length; i++) expect(a.solunar[i].peak.getTime()).toBeGreaterThanOrEqual(a.solunar[i - 1].peak.getTime());
    for (const p of a.solunar) {
      expect(p.peak.getTime()).toBeGreaterThanOrEqual(day.getTime());
      expect(p.peak.getTime()).toBeLessThanOrEqual(day.getTime() + 24 * HOUR);
      expect(p.end.getTime() - p.start.getTime()).toBe(p.kind === 'major' ? 2 * HOUR : HOUR);
    }
    expect(a.rating).toBeGreaterThanOrEqual(0);
    expect(a.rating).toBeLessThanOrEqual(4);
    expect(a.moonIllumination).toBeGreaterThanOrEqual(0);
    expect(a.moonIllumination).toBeLessThanOrEqual(1);
  });
});

describe('moon helpers', () => {
  it('names the phases', () => {
    expect(moonPhaseName(0)).toBe('New moon');
    expect(moonPhaseName(0.99)).toBe('New moon');
    expect(moonPhaseName(0.1)).toBe('Waxing crescent');
    expect(moonPhaseName(0.25)).toBe('First quarter');
    expect(moonPhaseName(0.5)).toBe('Full moon');
    expect(moonPhaseName(0.75)).toBe('Last quarter');
    expect(moonPhaseName(0.85)).toBe('Waning crescent');
  });

  it('finds alternating overhead and underfoot transits about 12.4 hours apart', () => {
    const start = new Date('2026-12-14T06:00:00Z');
    const t = moonTransits(start, new Date(start.getTime() + 72 * HOUR), austin);
    expect(t.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < t.length; i++) {
      expect(t[i].upper).toBe(!t[i - 1].upper);
      const gap = (t[i].time.getTime() - t[i - 1].time.getTime()) / HOUR;
      expect(gap).toBeGreaterThan(11.5);
      expect(gap).toBeLessThan(13.5);
    }
  });

  it('agrees with suncalc on moonrise', () => {
    const day = new Date('2026-12-14T06:00:00Z');
    const ours = moonRiseSet(day, austin).rise!;
    // Minutes east of UTC: -360 is CST, so suncalc scans the same local day.
    const theirs = SunCalc.getMoonTimes(day, austin[1], austin[0], -360).rise!;
    expect(Math.abs(ours.getTime() - theirs.getTime())).toBeLessThan(3 * MIN);
  });

  it('finds moonrise and moonset where the moon crosses the horizon', () => {
    const day = new Date('2026-12-14T06:00:00Z');
    const { rise, set } = moonRiseSet(day, austin);
    expect(rise ?? set).toBeDefined();
    for (const t of [rise, set]) {
      if (!t) continue;
      expect(t.getTime()).toBeGreaterThanOrEqual(day.getTime());
      expect(t.getTime()).toBeLessThanOrEqual(day.getTime() + 24 * HOUR);
      // suncalc 2 reports altitude in degrees.
      const alt = SunCalc.getMoonPosition(t, austin[1], austin[0]).altitude;
      expect(Math.abs(alt - 0.133)).toBeLessThan(0.1);
    }
  });
});
