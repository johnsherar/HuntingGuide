import { afterEach, describe, expect, it, vi } from 'vitest';
import { coopsUrl, fetchMeasured, fetchTurns, gmtStamp, hourGrid, interpolate, onGrid, parseGmt } from '../src/lib/tides.ts';

describe('time stamps', () => {
  it('round-trips the API’s GMT formats', () => {
    const t = Date.UTC(2026, 11, 15, 6, 0);
    expect(gmtStamp(t)).toBe('20261215 06:00');
    expect(parseGmt('2026-12-15 06:00')).toBe(t);
    expect(parseGmt('2026-12-15')).toBeNaN();
  });

  it('builds requests in GMT, feet and MLLW, naming the app but not the user', () => {
    const url = coopsUrl({ product: 'predictions', station: '8774230' });
    expect(url.origin + url.pathname).toBe('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      product: 'predictions',
      station: '8774230',
      datum: 'MLLW',
      time_zone: 'gmt',
      units: 'english',
      format: 'json',
      application: 'TexasPublicHuntingMap',
    });
  });
});

describe('series helpers', () => {
  const h = 3600_000;
  const rows = [
    { t: 0, v: 1 },
    { t: h, v: 2 },
    { t: 2 * h, v: 0 },
  ];

  it('puts readings on an hourly grid', () => {
    expect(hourGrid(0, 3)).toEqual([0, h, 2 * h, 3 * h]);
    expect(onGrid(hourGrid(0, 3), rows)).toEqual([1, 2, 0, null]);
  });

  it('fills a missed reading from the nearest one within the tolerance', () => {
    const gappy = [
      { t: 0, v: 1 },
      { t: h + 6 * 60_000, v: 2 },
      { t: 3 * h - 20 * 60_000, v: 3 },
    ];
    expect(onGrid(hourGrid(0, 3), gappy)).toEqual([1, null, null, null]);
    expect(onGrid(hourGrid(0, 3), gappy, 18 * 60_000)).toEqual([1, 2, null, null]);
    expect(onGrid(hourGrid(0, 3), gappy, 30 * 60_000)).toEqual([1, 2, null, 3]);
  });

  it('interpolates between readings', () => {
    expect(interpolate(rows, h / 2)).toBeCloseTo(1.5);
    expect(interpolate(rows, 1.5 * h)).toBeCloseTo(1);
    expect(interpolate(rows, 3 * h)).toBeNull();
  });
});

describe('fetching', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads highs and lows', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          predictions: [
            { t: '2026-12-15 15:21', v: '0.043', type: 'H' },
            { t: '2026-12-16 02:24', v: '-0.114', type: 'L' },
            { t: '2026-12-16 14:32', v: '', type: 'H' },
          ],
        }),
      ),
    );
    const turns = await fetchTurns('8774230', Date.UTC(2026, 11, 15, 6), 72);
    expect(turns).toEqual([
      { t: Date.UTC(2026, 11, 15, 15, 21), v: 0.043, high: true },
      { t: Date.UTC(2026, 11, 16, 2, 24), v: -0.114, high: false },
    ]);
  });

  it('passes on NOAA’s error message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'No data was found. This product may not be offered at this station.' } })));
    await expect(fetchMeasured('8770557', 0, 24)).rejects.toThrow('No data was found. This product may not be offered at this station');
  });
});
