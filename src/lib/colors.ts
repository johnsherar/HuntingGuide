/**
 * Color roles for the map. The map is an "all pairs" form (any two classes can
 * sit side by side), so it uses only the first three validated categorical
 * slots, one per access class. Land type is carried by labels, the list and
 * the detail panel instead of by hue. CSS uses the same values (styles.css).
 */
import type { LandProps } from '../types.ts';

export type Theme = 'light' | 'dark';
export type MapClass = 'aph' | 'open' | 'limited' | 'unknown' | 'closed';

export const MAP_CLASS_ORDER: MapClass[] = ['aph', 'open', 'limited', 'unknown', 'closed'];

export const MAP_CLASS_LABELS: Record<MapClass, string> = {
  aph: 'Open with the APH permit',
  open: 'Open with a license or agency permit',
  limited: 'Drawn or restricted hunts only',
  unknown: 'Hunting status not verified',
  closed: 'Closed to hunting',
};

/** Short form for list rows and badges. */
export const MAP_CLASS_SHORT: Record<MapClass, string> = {
  aph: 'APH permit',
  open: 'Open',
  limited: 'Draw / restricted',
  unknown: 'Not verified',
  closed: 'Closed',
};

export function mapClass(p: Pick<LandProps, 'status' | 'access'>): MapClass {
  if (p.status === 'closed') return 'closed';
  if (p.status === 'unknown') return 'unknown';
  if (p.status === 'limited') return 'limited';
  return p.access.includes('aph') ? 'aph' : 'open';
}

export interface MapPalette {
  aph: string;
  open: string;
  limited: string;
  unknown: string;
  closed: string;
  surface: string;
  ink: string;
  ink2: string;
  grid: string;
  baseline: string;
  critical: string;
  /** Neutral fill for private in-holdings. */
  privateFill: string;
  /** Forest roads for highway-legal vehicles (categorical violet), and routes open to OHVs (magenta): hues the land classes don't use. */
  road: string;
  ohv: string;
}

export const PALETTE: Record<Theme, MapPalette> = {
  light: {
    aph: '#257de0',
    open: '#00b894',
    limited: '#f47230',
    unknown: '#8f8f8f',
    closed: '#6b6b6b',
    surface: '#ffffff',
    ink: '#191919',
    ink2: '#666666',
    grid: '#e7e7e7',
    baseline: '#c2c2c2',
    critical: '#dc3c3d',
    privateFill: '#7a7a7a',
    road: '#6a4ce2',
    ohv: '#ee7fac',
  },
  dark: {
    aph: '#338ced',
    open: '#00a888',
    limited: '#e76624',
    unknown: '#8a8a8a',
    closed: '#6b6b6b',
    surface: '#191919',
    ink: '#efefef',
    ink2: '#9c9c9c',
    grid: '#303030',
    baseline: '#474747',
    critical: '#dc3c3d',
    privateFill: '#9a9a9a',
    road: '#9887ef',
    ohv: '#e24d8b',
  },
};

/**
 * Hunting-pressure levels 1–5 (Very low → Very high): one blue ramp, an ordinal form, validated with
 * the dataviz palette check (--ordinal). Light runs light→dark from step 250; dark runs dark→light
 * from step 600, so the low end recedes toward each surface. Places without an estimate use `unknown`.
 */
export const PRESSURE_RAMP: Record<Theme, string[]> = {
  light: ['#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96'],
  dark: ['#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7'],
};

/** U.S. Drought Monitor category colors (the map convention readers know). */
export const DROUGHT_COLORS = ['#ffff00', '#fcd37f', '#ffaa00', '#e60000', '#730000'];
export const DROUGHT_LABELS = [
  'D0 Abnormally dry',
  'D1 Moderate drought',
  'D2 Severe drought',
  'D3 Extreme drought',
  'D4 Exceptional drought',
];
