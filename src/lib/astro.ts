/**
 * Sun, moon, legal shooting hours and solunar periods, computed in the browser
 * with SunCalc. Times are returned as Date objects; format them in the land's
 * time zone.
 */
import * as SunCalc from 'suncalc';
import type { LngLat } from './geo.ts';

export interface SolunarPeriod {
  kind: 'major' | 'minor';
  /** What drives the period. */
  label: string;
  start: Date;
  end: Date;
  peak: Date;
}

export interface DayAstro {
  date: Date;
  sunrise: Date;
  sunset: Date;
  /** Legal shooting hours for most game: 30 min before sunrise to 30 min after sunset. */
  shootStart: Date;
  shootEnd: Date;
  /** Migratory game birds: 30 min before sunrise to sunset. */
  migratoryEnd: Date;
  civilDawn: Date;
  civilDusk: Date;
  moonrise?: Date;
  moonset?: Date;
  moonPhase: number;
  moonIllumination: number;
  moonPhaseName: string;
  solunar: SolunarPeriod[];
  /** 0–4 rough activity rating from solunar overlap with dawn/dusk and moon phase. */
  rating: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;

export function moonPhaseName(phase: number): string {
  if (phase < 0.03 || phase > 0.97) return 'New moon';
  if (phase < 0.22) return 'Waxing crescent';
  if (phase < 0.28) return 'First quarter';
  if (phase < 0.47) return 'Waxing gibbous';
  if (phase < 0.53) return 'Full moon';
  if (phase < 0.72) return 'Waning gibbous';
  if (phase < 0.78) return 'Last quarter';
  return 'Waning crescent';
}

/**
 * Find moon transits (upper = overhead, lower = underfoot) between start and end
 * by locating local extrema of the moon's altitude.
 */
export function moonTransits(start: Date, end: Date, pt: LngLat): { time: Date; upper: boolean }[] {
  const step = 10 * MIN;
  const out: { time: Date; upper: boolean }[] = [];
  const alt = (t: number) => SunCalc.getMoonPosition(new Date(t), pt[1], pt[0]).altitude;
  let prev = alt(start.getTime() - step);
  let cur = alt(start.getTime());
  for (let t = start.getTime(); t <= end.getTime(); t += step) {
    const next = alt(t + step);
    const isMax = cur > prev && cur >= next;
    const isMin = cur < prev && cur <= next;
    if (isMax || isMin) {
      // refine with a parabola through the three samples
      const denom = prev - 2 * cur + next;
      const offset = denom !== 0 ? ((prev - next) / (2 * denom)) * step : 0;
      out.push({ time: new Date(t + offset), upper: isMax });
    }
    prev = cur;
    cur = next;
  }
  return out;
}

/**
 * Moonrise/moonset within [day, day + 24h), found by scanning the moon's altitude.
 * Scanning from the land's local midnight keeps the day right whatever time zone
 * the viewer's browser is in.
 */
export function moonRiseSet(day: Date, pt: LngLat): { rise?: Date; set?: Date } {
  // suncalc 2 gives refraction-corrected altitudes in degrees; 0.133° allows for the moon's radius and parallax.
  const h0 = 0.133;
  const step = 10 * MIN;
  const start = day.getTime();
  const f = (t: number) => SunCalc.getMoonPosition(new Date(t), pt[1], pt[0]).altitude - h0;
  let rise: Date | undefined;
  let set: Date | undefined;
  let prev = f(start);
  for (let t = start + step; t <= start + 24 * HOUR; t += step) {
    const cur = f(t);
    if (prev < 0 && cur >= 0 && !rise) rise = new Date(t - step + (step * -prev) / (cur - prev));
    if (prev >= 0 && cur < 0 && !set) set = new Date(t - step + (step * prev) / (prev - cur));
    prev = cur;
  }
  return { rise, set };
}

function overlapMinutes(a0: number, a1: number, b0: number, b1: number) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / MIN;
}

/**
 * Astronomy for the local calendar day that contains `day` (pass local midnight).
 */
export function dayAstro(day: Date, pt: LngLat): DayAstro {
  const noon = new Date(day.getTime() + 12 * HOUR);
  const times = SunCalc.getTimes(noon, pt[1], pt[0]);
  // SunCalc returns null only in polar day/night, which never happens in Texas.
  const sunrise = times.sunrise ?? new Date(noon.getTime() - 6 * HOUR);
  const sunset = times.sunset ?? new Date(noon.getTime() + 6 * HOUR);
  const civilDawn = times.dawn ?? sunrise;
  const civilDusk = times.dusk ?? sunset;
  const moon = moonRiseSet(day, pt);
  const illum = SunCalc.getMoonIllumination(noon);
  const dayStart = day.getTime();
  const dayEnd = dayStart + 24 * HOUR;

  const solunar: SolunarPeriod[] = [];
  for (const tr of moonTransits(new Date(dayStart), new Date(dayEnd), pt)) {
    solunar.push({
      kind: 'major',
      label: tr.upper ? 'Moon overhead' : 'Moon underfoot',
      peak: tr.time,
      start: new Date(tr.time.getTime() - HOUR),
      end: new Date(tr.time.getTime() + HOUR),
    });
  }
  for (const [t, label] of [
    [moon.rise, 'Moonrise'],
    [moon.set, 'Moonset'],
  ] as const) {
    if (t && t.getTime() >= dayStart && t.getTime() < dayEnd) {
      solunar.push({ kind: 'minor', label, peak: t, start: new Date(t.getTime() - 30 * MIN), end: new Date(t.getTime() + 30 * MIN) });
    }
  }
  solunar.sort((a, b) => a.peak.getTime() - b.peak.getTime());

  // Rating: solunar periods that overlap the first/last two hours of light, plus new/full moon.
  const dawn0 = sunrise.getTime() - HOUR;
  const dawn1 = sunrise.getTime() + 2 * HOUR;
  const dusk0 = sunset.getTime() - 2 * HOUR;
  const dusk1 = sunset.getTime() + HOUR;
  let score = 0;
  for (const p of solunar) {
    const o = overlapMinutes(p.start.getTime(), p.end.getTime(), dawn0, dawn1) + overlapMinutes(p.start.getTime(), p.end.getTime(), dusk0, dusk1);
    if (o > 0) score += p.kind === 'major' ? 1.5 : 0.75;
  }
  const phase = illum.phase;
  if (phase < 0.08 || phase > 0.92 || Math.abs(phase - 0.5) < 0.08) score += 1;
  const rating = Math.max(0, Math.min(4, Math.round(score)));

  return {
    date: day,
    sunrise,
    sunset,
    shootStart: new Date(sunrise.getTime() - 30 * MIN),
    shootEnd: new Date(sunset.getTime() + 30 * MIN),
    migratoryEnd: sunset,
    civilDawn,
    civilDusk,
    moonrise: moon.rise,
    moonset: moon.set,
    moonPhase: phase,
    moonIllumination: illum.fraction,
    moonPhaseName: moonPhaseName(phase),
    solunar,
    rating,
  };
}

/** Midnight (as a Date) of the calendar day `offset` days from today in a time zone. */
export function localMidnight(timeZone: string, offsetDays = 0, from = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(from);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const y = get('year');
  const m = get('month');
  const d = get('day') + offsetDays;
  // Start from UTC midnight and correct by the zone's offset at that instant.
  const guess = Date.UTC(y, m - 1, d);
  const offset = zoneOffsetMinutes(timeZone, new Date(guess));
  const t = guess - offset * MIN;
  // Re-check in case the offset changed across DST.
  const offset2 = zoneOffsetMinutes(timeZone, new Date(t));
  return new Date(guess - offset2 * MIN);
}

/** Minutes the zone is ahead of UTC at the given instant (negative in the Americas). */
export function zoneOffsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - at.getTime()) / MIN);
}
