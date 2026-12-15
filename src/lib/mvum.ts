/**
 * Forest Service Motor Vehicle Use Map routes: open dates, vehicle classes,
 * and the MapLibre expression that tells whether a route is open today.
 */
import type { ExpressionSpecification } from 'maplibre-gl';
import type { MvumProps, MvumVehicles } from '../types.ts';
import { todayInTexas } from './drawn.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Today in Texas as month*100+day (Dec 15 → 1215). */
export function mmddInTexas(now: Date = new Date()): number {
  const iso = todayInTexas(now);
  return Number(iso.slice(5, 7)) * 100 + Number(iso.slice(8, 10));
}

const inRange = (s: number, e: number, d: number) => (s <= e ? d >= s && d <= e : d >= s || d <= e);

export function isOpenOn(p: Pick<MvumProps, 's1' | 'e1' | 's2' | 'e2'>, mmdd: number): boolean {
  return inRange(p.s1, p.e1, mmdd) || (p.s2 != null && p.e2 != null && inRange(p.s2, p.e2, mmdd));
}

export const isYearlong = (p: Pick<MvumProps, 's1' | 'e1' | 's2'>) => p.s1 === 101 && p.e1 === 1231 && p.s2 == null;

const fmtMmdd = (v: number) => `${MONTHS[Math.floor(v / 100) - 1] ?? '?'} ${v % 100}`;

/** "All year", "Sep 1 – Feb 15" or "Sep 1 – Feb 15 and Apr 1 – May 15". */
export function openText(p: Pick<MvumProps, 's1' | 'e1' | 's2' | 'e2'>): string {
  if (isYearlong(p)) return 'All year';
  const one = `${fmtMmdd(p.s1)} – ${fmtMmdd(p.e1)}`;
  return p.s2 != null && p.e2 != null ? `${one} and ${fmtMmdd(p.s2)} – ${fmtMmdd(p.e2)}` : one;
}

export const VEHICLE_TEXT: Record<MvumVehicles, string> = {
  highway: 'Highway-legal vehicles only',
  all: 'All vehicles, including OHVs',
  ohv: 'Off-highway vehicles 50 inches wide or less',
};

/** True when the route is open on `mmdd`, as a MapLibre expression over s1/e1/s2/e2. */
export function openOnExpr(mmdd: number): ExpressionSpecification {
  const range = (s: string, e: string): ExpressionSpecification => [
    'case',
    ['<=', ['get', s], ['get', e]],
    ['all', ['>=', mmdd, ['get', s]], ['<=', mmdd, ['get', e]]],
    ['any', ['>=', mmdd, ['get', s]], ['<=', mmdd, ['get', e]]],
  ];
  return ['any', range('s1', 'e1'), ['case', ['has', 's2'], range('s2', 'e2'), false]];
}
