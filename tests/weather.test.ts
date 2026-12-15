import { describe, expect, it } from 'vitest';
import { cumulative, isoDate, pressureTrend, summarizePast, summarizeWindow, yearEarlier, type HourlyWx } from '../src/lib/weather.ts';

const HOUR = 3_600_000;
const t0 = Date.parse('2026-12-15T12:00:00Z');

function hourly(n: number, f: (i: number) => Partial<Record<keyof Omit<HourlyWx, 'time'>, number | null>>): HourlyWx {
  const h: HourlyWx = { time: [], temp: [], humidity: [], dewPoint: [], precipProb: [], precip: [], code: [], pressure: [], cloud: [], wind: [], windDir: [], gust: [] };
  for (let i = 0; i < n; i++) {
    h.time.push(t0 + i * HOUR);
    const v = f(i);
    for (const k of Object.keys(h) as (keyof HourlyWx)[]) if (k !== 'time') (h[k] as (number | null)[]).push(v[k] ?? null);
  }
  return h;
}

describe('dates', () => {
  it('formats the local date of an instant', () => {
    expect(isoDate(Date.parse('2026-12-15T03:00:00Z'), 'America/Chicago')).toBe('2026-12-14');
    expect(isoDate(Date.parse('2026-12-15T07:00:00Z'), 'America/Chicago')).toBe('2026-12-15');
  });

  it('steps back one year, turning Feb 29 into Feb 28', () => {
    expect(yearEarlier('2026-12-14')).toBe('2025-12-14');
    expect(yearEarlier('2028-02-29')).toBe('2027-02-28');
    expect(yearEarlier('2026-01-05')).toBe('2025-01-05');
  });
});

describe('summarizeWindow', () => {
  // Hours 0..5: temps 40..45, winds from 350° and 10° alternately (a north wind), pressure falling.
  const h = hourly(6, (i) => ({
    temp: 40 + i,
    wind: 10,
    windDir: i % 2 ? 10 : 350,
    gust: 12 + i,
    precipProb: [0, 5, 20, 10, null, 0][i],
    pressure: 30.1 - i * 0.01,
    code: [0, 1, 3, 1, 0, 0][i],
  }));

  it('averages over the window, padded by half an hour each side', () => {
    const w = summarizeWindow(h, t0 + HOUR, t0 + 3 * HOUR);
    expect(w.temp).toBeCloseTo(42, 6); // hours 1..3
    expect(w.wind).toBe(10);
    expect(w.gust).toBe(15);
    expect(w.precipProb).toBe(20);
    expect(w.pressureChange).toBeCloseTo(-0.02, 6);
    expect(w.code).toBe(3);
  });

  it('averages wind direction around the compass', () => {
    const w = summarizeWindow(h, t0, t0 + 5 * HOUR);
    // 350° and 10° average to north, not 180°.
    expect(Math.min(w.dir!, 360 - w.dir!)).toBeLessThan(0.001);
  });

  it('returns nulls for a window with no data', () => {
    const w = summarizeWindow(h, t0 + 48 * HOUR, t0 + 50 * HOUR);
    expect(w).toMatchObject({ temp: null, wind: null, gust: null, dir: null, precipProb: null, pressureChange: null, code: null });
  });
});

describe('pressureTrend', () => {
  const rising = hourly(8, (i) => ({ pressure: 30 + i * 0.01 }));
  const falling = hourly(8, (i) => ({ pressure: 30 - i * 0.01 }));
  const steady = hourly(8, (i) => ({ pressure: 30 + (i % 2) * 0.005 }));

  it('compares with three hours earlier', () => {
    expect(pressureTrend(rising, t0 + 5 * HOUR + 1)).toMatchObject({ trend: 'rising' });
    expect(pressureTrend(rising, t0 + 5 * HOUR + 1)!.change).toBeCloseTo(0.03, 6);
    expect(pressureTrend(falling, t0 + 5 * HOUR)).toMatchObject({ trend: 'falling' });
    expect(pressureTrend(steady, t0 + 6 * HOUR)).toMatchObject({ trend: 'steady' });
  });

  it('uses the last hour after the forecast ends and gives up without three hours of history', () => {
    expect(pressureTrend(rising, t0 + 100 * HOUR)!.change).toBeCloseTo(0.03, 6);
    expect(pressureTrend(rising, t0 + HOUR)).toBeNull();
    expect(pressureTrend(rising, t0 - HOUR)).toBeNull();
  });
});

describe('past weather', () => {
  it('summarizes highs, lows and rain, skipping gaps', () => {
    const s = summarizePast([60, null, 70], [30, 35, null], [0, 0.25, null]);
    expect(s).toEqual({ days: 3, rain: 0.25, rainDays: 1, avgHigh: 65, avgLow: 32.5, minLow: 30 });
  });

  it('keeps a running total that treats gaps as zero', () => {
    expect(cumulative([1, null, 2, 0.5])).toEqual([1, 1, 3, 3.5]);
    expect(cumulative([])).toEqual([]);
  });
});
