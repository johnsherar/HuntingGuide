/**
 * Recent game-bird sightings from eBird. The API is free but needs a personal
 * key: the key stays in this browser's local storage and is sent only to
 * api.ebird.org, in the X-eBirdApiToken header.
 */
import type { Species } from '../types.ts';
import { haversineMiles, type LngLat } from './geo.ts';

export const EBIRD_KEYGEN = 'https://ebird.org/api/keygen';
const STORAGE_KEY = 'texas-hunting-map:ebird-key';

export function getEbirdKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setEbirdKey(key: string) {
  try {
    if (key) localStorage.setItem(STORAGE_KEY, key);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage can be blocked; the key then lasts for this page only */
  }
}

/** Game groups for hunted Texas birds, by genus (or genus + species). Protected look-alikes are left out. */
const GAME_GENERA: [RegExp, Species][] = [
  // Whistling-ducks, geese, dabbling and diving ducks, mergansers, and the American Coot.
  [/^(Dendrocygna|Anser|Branta|Aix|Spatula|Mareca|Anas|Aythya|Bucephala|Lophodytes|Mergus|Oxyura|Melanitta|Clangula|Somateria|Histrionicus) /, 'waterfowl'],
  [/^Fulica americana$/, 'waterfowl'],
  [/^(Zenaida|Streptopelia|Leptotila) /, 'dove'],
  [/^Columba livia$/, 'dove'],
  [/^(Antigone canadensis|Scolopax minor|Gallinago delicata|Porzana carolina|Gallinula galeata|Porphyrio martinica)$/, 'migratory'],
  [/^Rallus (elegans|crepitans|limicola)$/, 'migratory'],
  [/^(Colinus virginianus|Callipepla squamata|Callipepla gambelii|Phasianus colchicus|Ortalis vetula)$/, 'upland'],
  [/^Meleagris gallopavo$/, 'turkey'],
];

/** Game group of a bird by scientific name, or null when it is not a Texas game bird. */
export function gameGroup(sciName: string): Species | null {
  const name = sciName.trim();
  for (const [re, group] of GAME_GENERA) if (re.test(name)) return group;
  return null;
}

/** Display order and labels for the bird groups. */
export const BIRD_GROUPS: { id: Species; label: string }[] = [
  { id: 'waterfowl', label: 'Ducks, geese & coots' },
  { id: 'dove', label: 'Doves & pigeons' },
  { id: 'migratory', label: 'Cranes, woodcock, snipe, rails & gallinules' },
  { id: 'upland', label: 'Quail, pheasant & chachalaca' },
  { id: 'turkey', label: 'Wild turkey' },
];

interface EbirdObs {
  speciesCode: string;
  comName: string;
  sciName: string;
  locName: string;
  obsDt: string;
  howMany?: number;
  lat: number;
  lng: number;
  locationPrivate?: boolean;
  subId?: string;
}

export interface BirdSighting {
  code: string;
  common: string;
  sci: string;
  group: Species;
  /** Birds counted on the most recent checklist with the species (when given). */
  count?: number;
  /** "2026-12-13 07:30" local time, as eBird gives it. */
  date: string;
  place: string;
  /** Hotspot names are public; private locations are shown without a name. */
  privatePlace: boolean;
  miles: number;
  /** The checklist with this sighting. */
  checklist?: string;
}

export interface GameBirdReport {
  birds: BirdSighting[];
  /** The latest Whooping Crane report in range: protected, and easy to confuse with a Sandhill Crane. */
  whoopingCrane?: { date: string; miles: number };
}

export class EbirdKeyError extends Error {}

/** eBird keys are short strings of letters and digits. */
export const isEbirdKey = (key: string) => /^[A-Za-z0-9]{6,40}$/.test(key);

/** Search radius: the land's half-diagonal plus 10 km, between 25 km and eBird's 50 km limit. */
export function ebirdRadiusKm(bbox: [number, number, number, number]): number {
  const halfDiagonalKm = (haversineMiles([bbox[0], bbox[1]], [bbox[2], bbox[3]]) * 1.609344) / 2;
  return Math.round(Math.min(50, Math.max(25, halfDiagonalKm + 10)));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-13 07:30" → "Today, 7:30 AM", "Yesterday" or "Dec 13, 7:30 AM", given today's date (YYYY-MM-DD). */
export function fmtObsDate(obsDt: string, today: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?/.exec(obsDt.trim());
  if (!m) return obsDt;
  const [, y, mo, d, hh, mm] = m;
  const date = `${y}-${mo}-${d}`;
  const t = new Date(`${today}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  const yesterday = t.toISOString().slice(0, 10);
  let day = date === today ? 'Today' : date === yesterday ? 'Yesterday' : `${MONTHS[Number(mo) - 1]} ${Number(d)}`;
  if (date !== today && date !== yesterday && y !== today.slice(0, 4)) day += `, ${y}`;
  if (hh == null) return day;
  const h = Number(hh);
  return `${day}, ${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * The most recent sighting of each game bird within `km` (eBird's limit is 50)
 * over the last `days` (up to 30).
 */
export async function fetchGameBirds(pt: LngLat, key: string, days: number, km: number, signal?: AbortSignal): Promise<GameBirdReport> {
  const url = new URL('https://api.ebird.org/v2/data/obs/geo/recent');
  url.searchParams.set('lat', pt[1].toFixed(4));
  url.searchParams.set('lng', pt[0].toFixed(4));
  url.searchParams.set('dist', String(Math.min(50, Math.max(1, Math.round(km)))));
  url.searchParams.set('back', String(Math.min(30, Math.max(1, Math.round(days)))));
  url.searchParams.set('maxResults', '10000');
  const r = await fetch(url, { headers: { 'X-eBirdApiToken': key }, signal });
  if (r.status === 401 || r.status === 403) throw new EbirdKeyError('eBird did not accept this API key.');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const rows = (await r.json()) as EbirdObs[];
  const birds: BirdSighting[] = [];
  let whoopingCrane: GameBirdReport['whoopingCrane'];
  for (const o of rows) {
    const sci = (o.sciName ?? '').trim();
    if (sci === 'Grus americana') {
      whoopingCrane = { date: o.obsDt, miles: haversineMiles(pt, [o.lng, o.lat]) };
      continue;
    }
    const group = gameGroup(sci);
    if (!group) continue;
    birds.push({
      code: o.speciesCode,
      common: o.comName,
      sci,
      group,
      count: typeof o.howMany === 'number' ? o.howMany : undefined,
      date: o.obsDt,
      place: o.locName,
      privatePlace: !!o.locationPrivate,
      miles: haversineMiles(pt, [o.lng, o.lat]),
      checklist: o.subId && /^S\d+$/.test(o.subId) ? o.subId : undefined,
    });
  }
  const order = BIRD_GROUPS.map((g) => g.id);
  birds.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || b.date.localeCompare(a.date));
  return { birds, whoopingCrane };
}

/** eBird's species page. */
export const ebirdSpeciesUrl = (code: string) => `https://ebird.org/species/${encodeURIComponent(code)}`;

/** The checklist page of a sighting. */
export const ebirdChecklistUrl = (subId: string) => `https://ebird.org/checklist/${encodeURIComponent(subId)}`;
