import { describe, expect, it } from 'vitest';
import { mapClass } from '../src/lib/colors.ts';
import { compass, fmtAcres, fmtMiles, fmtTime, hpaToInHg, plural, tzAbbrev, wmoText } from '../src/lib/format.ts';

describe('number formatting', () => {
  it('formats acres, abbreviating very large areas', () => {
    expect(fmtAcres(2255)).toBe('2,255 acres');
    expect(fmtAcres(163_000)).toBe('163k acres');
    expect(fmtAcres(undefined)).toBe('—');
  });

  it('formats distances', () => {
    expect(fmtMiles(0)).toBe('You are inside');
    expect(fmtMiles(0.04)).toBe('<0.1 mi');
    expect(fmtMiles(3.44)).toBe('3.4 mi');
    expect(fmtMiles(24.6)).toBe('25 mi');
    expect(fmtMiles(1234.4)).toBe('1,234 mi');
    expect(fmtMiles(Infinity)).toBe('—');
  });

  it('pluralizes with a thousands separator', () => {
    expect(plural(1, 'ramp')).toBe('1 ramp');
    expect(plural(2, 'water body', 'water bodies')).toBe('2 water bodies');
    expect(plural(1200, 'acre')).toBe('1,200 acres');
  });

  it('converts hectopascals to inches of mercury', () => {
    expect(hpaToInHg(1013.25)).toBeCloseTo(29.92, 2);
  });
});

describe('weather text', () => {
  it('names wind directions on a 16-point compass', () => {
    expect(compass(0)).toBe('N');
    expect(compass(349)).toBe('N');
    expect(compass(337.5)).toBe('NNW');
    expect(compass(225)).toBe('SW');
    expect(compass(-90)).toBe('W');
    expect(compass(725)).toBe('N');
    expect(compass(null)).toBe('—');
  });

  it('describes WMO weather codes', () => {
    expect(wmoText(0)).toBe('Clear');
    expect(wmoText(95)).toBe('Thunderstorms');
    expect(wmoText(1000)).toBe('Unknown');
    expect(wmoText(undefined)).toBe('—');
  });
});

describe('time formatting', () => {
  it('formats in the land’s time zone, not the viewer’s', () => {
    const t = Date.parse('2026-12-15T12:42:00Z');
    expect(fmtTime(t, 'America/Chicago')).toBe('6:42 AM');
    expect(fmtTime(t, 'America/Denver')).toBe('5:42 AM');
    expect(tzAbbrev('America/Chicago', t)).toBe('CST');
    expect(tzAbbrev('America/Chicago', Date.parse('2026-07-01T12:00:00Z'))).toBe('CDT');
  });
});

describe('mapClass', () => {
  it('derives the map color class from status and access', () => {
    expect(mapClass({ status: 'open', access: ['aph'] })).toBe('aph');
    expect(mapClass({ status: 'open', access: ['license', 'aph'] })).toBe('aph');
    expect(mapClass({ status: 'open', access: ['permit'] })).toBe('open');
    expect(mapClass({ status: 'limited', access: ['aph', 'draw'] })).toBe('limited');
    expect(mapClass({ status: 'unknown', access: [] })).toBe('unknown');
    expect(mapClass({ status: 'closed', access: ['aph'] })).toBe('closed');
  });
});
