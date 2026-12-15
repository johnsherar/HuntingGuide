/** Hunting-pressure wording shared by the detail panel and the results list. */
import type { LandProps } from '../types.ts';

export const DEMAND_LEVELS = ['Very low', 'Low', 'Moderate', 'High', 'Very high'] as const;

/** Level 1–5 from the percentile rank (fifths of the places on the map). */
export function demandStep(rank: number): number {
  return Math.min(5, Math.floor(rank / 20) + 1);
}

export function demandLabel(p: LandProps): string | null {
  const d = p.pressure?.demand;
  return d ? `${DEMAND_LEVELS[demandStep(d.rank) - 1]} local demand` : null;
}

/** Visits per 1,000 acres, rounded for display. */
export function per1000(count: number, acres: number): number {
  const v = (count / acres) * 1000;
  return v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
}
