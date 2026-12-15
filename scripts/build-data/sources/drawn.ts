/**
 * TPWD Public Hunt Drawing: the drawn hunts at each area this season, last
 * season's applications and success, and the harvest results of past seasons.
 *
 *  - map-areas.php: every hunt area, with a map point and its hunt categories
 *  - hunt-area-details.phtml?OArea=XX: the hunts at one area
 *  - statistics/YYYY-YY-Harvest-Data.csv: the results of every hunt period
 *
 * Areas are linked to the lands already on the map by name (and by location for
 * refuges, WMAs and other federal land). Areas with no land yet (most state
 * parks and natural areas, the state forests and TPWD's hunts on leased private
 * land) become new lands, with a PAD-US boundary when one matches the name.
 */
import * as turf from '@turf/turf';
import type { Point } from 'geojson';
import type {
  Agency,
  Category,
  DrawnArea,
  DrawnHunt,
  DrawnHuntsFile,
  HarvestSeason,
  LandFeature,
  Species,
} from '../../../src/types.ts';
import { arcgisNear, arcgisQuery, SERVICES } from '../arcgis.ts';
import { acresOf, bboxOf, labelPoint, mergePolygons, roundGeom, toPolygonal, type Polygonal } from '../geo.ts';
import { sortSpecies, speciesIn } from '../species.ts';
import { fetchJson, fetchText, log, uniq } from '../util.ts';
import { DRAWN_URL } from './tpwd.ts';

const BASE = 'https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing';
/** TPWD names a season by the year it ends: 2027 is the 2026-27 season. */
export const HUNT_YEAR = 2027;
export const SEASON = '2026-27';
export const HARVEST_SEASONS = ['2025-26', '2024-25', '2023-24', '2022-23', '2021-22', '2020-21'];
export const areaUrl = (code: string) => `${BASE}/hunt-area-details.phtml?OArea=${encodeURIComponent(code)}`;
export const harvestUrl = (season: string) => `${BASE}/statistics/${season}-Harvest-Data.csv`;

// ---------------------------------------------------------------------------
// Text helpers

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
  eacute: 'é',
  ntilde: 'ñ',
};

/** Visible text of an HTML fragment, with whitespace collapsed. */
export function htmlText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE_RE = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/g;

/** "Dec 01, 2026" or "August 15, 2026" → "2026-12-01". */
export function isoDates(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(DATE_RE)) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    const day = Number(m[2]);
    if (mi < 0 || day < 1 || day > 31) continue;
    out.push(`${m[3]}-${String(mi + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return out;
}

function num(text: string | undefined): number | undefined {
  if (text == null) return undefined;
  const n = Number(text.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

function first(re: RegExp, s: string): string | undefined {
  return re.exec(s)?.[1];
}

/** Keep only links to Texas state web sites (the page is data, not trusted markup). */
function safeTxUrl(href: string | undefined): string | undefined {
  if (!href) return undefined;
  try {
    const u = new URL(htmlText(href), 'https://tpwd.texas.gov/');
    return u.protocol === 'https:' && /(^|\.)texas\.gov$/i.test(u.hostname) ? u.href : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Area page

/** Data block headers the parser does not use (reported once so new fields get noticed). */
export const unknownHeaders = new Set<string>();

/** Every hunt (`<section id="CODE">`) on a TPWD hunt-area page. */
export function parseAreaPage(html: string): DrawnHunt[] {
  const hunts: DrawnHunt[] = [];
  for (const m of html.matchAll(/<section id="([A-Za-z0-9]+)">([\s\S]*?)<\/section>/g)) {
    const hunt = parseHuntSection(m[1], m[2]);
    if (hunt) hunts.push(hunt);
  }
  return hunts;
}

function parseHuntSection(code: string, sec: string): DrawnHunt | null {
  const title = htmlText(first(/<span class="title">([\s\S]*?)<\/span>/, sec) ?? '');
  if (!title) return null;
  const hunt: DrawnHunt = { code, title, dates: [] };

  const brochure = safeTxUrl(first(/<a[^>]*class="download-link"[^>]*href="([^"]+)"/, sec) ?? first(/<a[^>]*href="([^"]+)"[^>]*class="download-link"/, sec));
  if (brochure) hunt.brochure = brochure;

  const price = /<span class="price([^"]*)">([\s\S]*?)<\/span>/.exec(sec);
  if (price) {
    const fee = num(htmlText(price[2]));
    if (fee !== undefined) hunt.appFee = fee;
    if (/expired|closed/i.test(price[1])) hunt.expired = true;
  }
  const button = /<div class="button([^"]*)">([\s\S]*?)<\/div>/.exec(sec);
  if (button && /expired|closed/i.test(`${button[1]} ${htmlText(button[2])}`)) hunt.expired = true;

  const notes: string[] = [];
  const notices = first(/<div class="notices">([\s\S]*?)<\/div>/, sec);
  for (const n of notices?.matchAll(/<span>([\s\S]*?)<\/span>/g) ?? []) {
    const t = htmlText(n[1]);
    if (!t) continue;
    if (/^Standbys? may be available/i.test(t)) {
      hunt.standby = true;
      continue;
    }
    if (/Annual Public Hunting Permit[^.]*to apply/i.test(t)) hunt.aphRequired = true;
    if (!notes.includes(t)) notes.push(t);
  }
  if (notes.length) hunt.notes = notes;

  const limits = htmlText(first(/<div class="limits">([\s\S]*?)<\/div>/, sec) ?? '');
  const deadline = /Deadline[^:]*:\s*([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})/i.exec(limits);
  if (deadline) hunt.deadline = isoDates(deadline[1])[0];
  if (/Deadline\s+Expired/i.test(limits)) hunt.expired = true;
  const group = /(\d+(?:\s*[–-]\s*\d+)?)\s+(people|persons?|hunters?)\s+per\s+application/i.exec(limits);
  if (group) hunt.groupSize = `${group[1].replace(/\s*[–-]\s*/, '–')} ${group[2]} per application`;
  if (/Annual Public Hunting Permit[^.]*required to apply/i.test(limits)) hunt.aphRequired = true;

  for (const chunk of sec.split(/<div class="data-wrapper[^"]*">/).slice(1)) {
    const header = htmlText(first(/<div class="data-header">([\s\S]*?)<\/div>/, chunk) ?? '');
    const cells = [...chunk.matchAll(/<div class="data-cell[^"]*">([\s\S]*?)<\/div>/g)].map((c) => c[1]);
    const texts = cells.map(htmlText).filter(Boolean);
    const all = texts.join(' ');
    if (/^hunt dates$/i.test(header)) {
      for (const t of texts) {
        const d = isoDates(t);
        if (d.length) hunt.dates.push([d[0], d[d.length - 1]]);
      }
    } else if (/^bag limits?$/i.test(header)) {
      const bag = cells.flatMap((c) => c.split(/<hr\s*\/?>/i)).map(htmlText).filter(Boolean);
      if (bag.length) hunt.bag = bag;
    } else if (/^only means allowed$/i.test(header)) {
      if (all) hunt.meansAllowed = all;
    } else if (/^means not allowed$/i.test(header)) {
      if (all) hunt.meansNotAllowed = all;
    } else if (/^hunt restrictions?$/i.test(header)) {
      if (all) hunt.restrictions = all;
    } else if (/^hunt method$/i.test(header)) {
      if (all) hunt.method = all.replace(/\s+;/g, ';');
    } else if (/^baiting$/i.test(header)) {
      if (all) hunt.baiting = all;
    } else if (/^(permits|groups|permits or groups|permits\/groups)$/i.test(header)) {
      hunt.unit = /group/i.test(header) && !/permit/i.test(header) ? 'groups' : 'permits';
      hunt.available = num(first(/Available:\s*([\d,]+)/i, all));
      hunt.feeAdult = num(first(/Fee per adult:\s*\$?\s*([\d.,]+)/i, all));
      hunt.feeYouth = num(first(/Fee per youth:\s*\$?\s*([\d.,]+)/i, all));
    } else if (/^age requirements?$/i.test(header)) {
      if (texts.length) hunt.ages = texts.map((t) => t.replace(/(\d+)\s*-\s*(\d+)/, '$1–$2'));
    } else if (/^last year$/i.test(header)) {
      const ly = {
        applications: num(first(/Applications:\s*([\d,]+)/i, all)),
        permits: num(first(/Permits(?:\s*\/\s*Groups)?:\s*([\d,]+)/i, all)),
        success: num(first(/Success Rate:\s*([\d.]+)\s*%/i, all)),
      };
      if (ly.applications !== undefined || ly.permits !== undefined || ly.success !== undefined) hunt.lastYear = ly;
    } else if (header) {
      unknownHeaders.add(header);
    }
  }
  return hunt;
}

// ---------------------------------------------------------------------------
// Harvest results

/** Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF, BOM). */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const HARVEST_EXOTIC = /\b(exotics?|aoudad|axis|sambar|sika|fallow|blackbuck|oryx|gemsbok|elk|mouflon|nilgai)\b/i;

/** Game group for a species label in the harvest file ("Axis Deer" is an exotic, not a deer). */
export function harvestGroup(label: string | undefined): Species | undefined {
  const t = (label ?? '').trim();
  if (!t || /^(null|no data)$/i.test(t)) return undefined;
  if (HARVEST_EXOTIC.test(t)) return 'exotic';
  if (/migratory/i.test(t)) return 'migratory';
  return speciesIn(t)[0];
}

function count(s: string | undefined): number {
  const n = Number(String(s ?? '').replace(/[,\s%]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * One season's results by area. The file has a row per species for each hunt
 * period, so hunters are counted once per period and harvest is summed.
 */
export function parseHarvest(text: string, season: string): Map<string, HarvestSeason> {
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((h) => h.trim());
  const col = (re: RegExp) => header.findIndex((h) => re.test(h));
  const iCat = col(/^Category$/i);
  const iArea = col(/^Area$/i);
  const iPeriod = col(/^Period$/i);
  const iBegin = col(/^Period Begin/i);
  const iEnd = col(/^Period End/i);
  const iCancel = col(/^Period Cancelled/i);
  const iHunters = col(/^Total Nbr of Hunt Participants/i);
  const iSuccess = col(/^Nbr of Successful Hunters/i);
  const iTarget = col(/^Targeted Species/i);
  const iOther = col(/^Non-Targeted Species/i);
  if ([iCat, iArea, iHunters, iSuccess, iTarget, iOther].some((i) => i < 0)) {
    throw new Error(`Unexpected columns in the ${season} harvest file: ${header.join(', ')}`);
  }
  interface Period {
    area: string;
    hunters: number;
    successful: number;
    harvest: Partial<Record<Species, number>>;
    seen: Set<string>;
  }
  const periods = new Map<string, Period>();
  for (const r of rows.slice(1)) {
    const area = (r[iArea] ?? '').trim();
    if (!area || !(r[iCat] ?? '').trim()) continue;
    if (iCancel >= 0 && /^y/i.test((r[iCancel] ?? '').trim())) continue;
    const key = [r[iCat], area, r[iPeriod], r[iBegin], r[iEnd]].join('|');
    let p = periods.get(key);
    if (!p) {
      p = { area, hunters: 0, successful: 0, harvest: {}, seen: new Set() };
      periods.set(key, p);
    }
    p.hunters = Math.max(p.hunters, count(r[iHunters]));
    p.successful = Math.max(p.successful, count(r[iSuccess]));
    for (const i of [iTarget, iOther]) {
      const g = harvestGroup(r[i]);
      const n = count(r[i + 1]) + count(r[i + 2]);
      const k = `${i}|${r[i]}|${r[i + 1]}|${r[i + 2]}`;
      if (!g || !n || p.seen.has(k)) continue;
      p.seen.add(k);
      p.harvest[g] = (p.harvest[g] ?? 0) + n;
    }
  }
  const out = new Map<string, HarvestSeason>();
  for (const p of periods.values()) {
    let s = out.get(p.area);
    if (!s) {
      s = { season, hunts: 0, hunters: 0, successful: 0, harvest: {} };
      out.set(p.area, s);
    }
    s.hunts++;
    s.hunters += p.hunters;
    s.successful += p.successful;
    for (const [k, v] of Object.entries(p.harvest)) s.harvest[k as Species] = (s.harvest[k as Species] ?? 0) + v;
  }
  return out;
}

/** Name key for joining the harvest files to the hunt areas (keeps "WMA", "SP" and the like). */
export function harvestKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Matching areas to lands

/** Words that say what kind of place it is rather than which place. */
const GENERIC = new Set([
  'wma', 'wildlife', 'management', 'mgt', 'area', 'areas', 'unit', 'units', 'tract', 'tracts',
  'sp', 'sna', 'hs', 'state', 'park', 'parks', 'natural', 'historic', 'site', 'recreation',
  'nwr', 'national', 'refuge', 'phl', 'public', 'hunting', 'land', 'lands', 'grassland', 'grasslands',
  'forest', 'forests', 'blm', 'annex', 'county', 'city', 'the', 'of', 'and', 'at',
]);

/** Distinctive words of a place name: "J. D. Murphree WMA – Big Hill Unit" → murphree, big, hill. */
export function nameTokens(name: string): string[] {
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ');
  return uniq(
    s
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 1 && !GENERIC.has(t))
      // "Caverns"/"Cavern", "Mountains"/"Mountain": plural and singular match.
      .map((t) => (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t)),
  );
}

/** "Neches River NWR - Rocky Point Unit" → base "Neches River NWR", tail "Rocky Point Unit". */
export function splitName(name: string): { base: string; tail?: string } {
  const m = /^(.*?)(?:\s+[-–—]\s*|\s*[-–—]\s+)(.+)$/.exec(name);
  return m ? { base: m[1], tail: m[2] } : { base: name };
}

export type AreaKind = 'park' | 'stateForest' | 'wma' | 'nwr' | 'phl' | 'private' | 'other';

/** Kind of hunt area, from its name and hunt categories (TPWD's private-land hunts all start with "PL"). */
export function areaKind(name: string, categories: string[]): AreaKind {
  if (categories.length && categories.every((c) => /^PL/i.test(c))) return 'private';
  if (/\bState Forest\b/i.test(name)) return 'stateForest';
  if (/\b(SP|SNA|HS|State Park|State Natural Area|State Historic Site)\b/i.test(name)) return 'park';
  if (NWR_RE.test(name)) return 'nwr';
  if (/\bWMA\b/i.test(name)) return 'wma';
  if (/\bPHL\b/i.test(name)) return 'phl';
  return 'other';
}

const NWR_RE = /\bNWR\b|National Wildlife Refuge/i;

/** Lands an area of this kind may belong to. */
function allowed(kind: AreaKind, l: LandFeature): boolean {
  const p = l.properties;
  switch (kind) {
    case 'park':
      return p.category === 'state-park';
    case 'nwr':
      return NWR_RE.test(p.name);
    case 'wma':
      return p.agencies.includes('TPWD') && !NWR_RE.test(p.name) && p.category !== 'state-park' && p.category !== 'dove';
    case 'phl':
      return p.category === 'phl';
    case 'other':
      return p.category !== 'dove';
    default:
      return false;
  }
}

export interface MatchCandidate {
  land: LandFeature;
  tokens: Set<string>;
}

export const candidatesFor = (lands: LandFeature[]): MatchCandidate[] =>
  lands.map((land) => ({ land, tokens: new Set(nameTokens(land.properties.name)) }));

/**
 * Lands whose name holds every word of `tokens`. An exact word match wins;
 * otherwise "all" keeps every hit (an area that spans a WMA's units) and
 * "closest" keeps the hits with the fewest extra words.
 */
function byName(tokens: string[], cands: MatchCandidate[], mode: 'all' | 'closest'): MatchCandidate[] {
  if (!tokens.length) return [];
  const hits = cands.filter((c) => tokens.every((t) => c.tokens.has(t)));
  const exact = hits.filter((c) => c.tokens.size === tokens.length);
  if (exact.length || mode === 'all') return exact.length ? exact : hits;
  const fewest = Math.min(...hits.map((c) => c.tokens.size));
  return hits.filter((c) => c.tokens.size === fewest);
}

function contains(land: LandFeature, pt: [number, number]): boolean {
  const g = land.geometry;
  if (g.type === 'Point') return false;
  const [w, s, e, n] = land.properties.bbox;
  if (pt[0] < w || pt[0] > e || pt[1] < s || pt[1] > n) return false;
  return turf.booleanPointInPolygon(turf.point(pt), turf.feature(g));
}

export interface AreaRef {
  name: string;
  kind: AreaKind;
  point?: [number, number];
  /** TPWD says the map point is not the hunt location. */
  vague?: boolean;
}

/** Lands on the map that a TPWD hunt area belongs to (empty when it needs a land of its own). */
export function matchArea(area: AreaRef, all: MatchCandidate[]): LandFeature[] {
  if (area.kind === 'private' || area.kind === 'stateForest') return [];
  const cands = all.filter((c) => allowed(area.kind, c.land));
  let hits = byName(nameTokens(area.name), cands, 'all');
  const { base, tail } = splitName(area.name);
  if (!hits.length && tail) hits = byName(nameTokens(base), cands, 'closest');
  if (!hits.length && tail && area.kind === 'other') hits = byName(nameTokens(tail), cands, 'closest');
  if (!hits.length && area.point && !area.vague && area.kind !== 'park') {
    const inside = cands.filter((c) => contains(c.land, area.point!));
    // The smallest land holding the point (a WMA inside a national forest, say).
    inside.sort((a, b) => (a.land.properties.acres ?? 0) - (b.land.properties.acres ?? 0));
    hits = inside.slice(0, 1);
  }
  return hits.map((c) => c.land);
}

// ---------------------------------------------------------------------------
// New lands for areas that are not on the map yet

interface Boundary {
  geom: Polygonal;
  /** PAD-US record ids, so two areas share a land only when they share the outline. */
  key: string;
  label: string;
}

function dissolve(polys: Polygonal[]): Polygonal | null {
  if (polys.length <= 1) return polys[0] ?? null;
  try {
    const u = turf.union(turf.featureCollection(polys.map((g) => turf.feature(g))));
    if (u) return toPolygonal(u.geometry);
  } catch {
    /* fall back to the parts as they are */
  }
  return mergePolygons(polys);
}

interface PadRow {
  id: number;
  unit: string;
  loc: string;
  unitTokens: Set<string>;
  locTokens: Set<string>;
}

const PARK_NAME = /\b(State Park|State Natural Area|State Historic Site|SP|SNA|SHS)\b/i;
const FOREST_NAME = /\bState Forest\b/i;

/** Texas PAD-US records (not federal) whose park or unit name contains a word. */
async function padusSearch(word: string): Promise<PadRow[]> {
  const w = word.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!w) return [];
  const feats = await arcgisQuery<Record<string, any>>(SERVICES.padusFee, {
    where: `State_Nm='TX' AND Mang_Type<>'FED' AND (UPPER(Unit_Nm) LIKE '%${w}%' OR UPPER(Loc_Nm) LIKE '%${w}%')`,
    outFields: 'OBJECTID,Unit_Nm,Loc_Nm',
    geometry: false,
    throttleMs: 300,
  });
  return feats.map((f) => {
    const unit = String(f.properties.Unit_Nm ?? '').trim();
    const loc = String(f.properties.Loc_Nm ?? '').trim();
    return { id: Number(f.properties.OBJECTID), unit, loc, unitTokens: new Set(nameTokens(unit)), locTokens: new Set(nameTokens(loc)) };
  });
}

/**
 * PAD-US records for one park name: an exact unit name ("Choke Canyon SP -
 * North Shore Unit"), else the park ("Bastrop State Park"), else for a unit of
 * a park the park's parcels near the TPWD map point.
 */
async function padusPart(part: string, kind: AreaKind, pt: [number, number]): Promise<{ ids: number[]; label: string } | null> {
  const tokens = nameTokens(part);
  if (!tokens.length) return null;
  const longest = [...tokens].sort((a, b) => b.length - a.length)[0];
  const nameOk = kind === 'stateForest' ? FOREST_NAME : PARK_NAME;
  const rows = (await padusSearch(longest)).filter((r) => nameOk.test(r.unit) || nameOk.test(r.loc));
  const has = (set: Set<string>, toks: string[]) => toks.every((t) => set.has(t));
  const exactLoc = rows.filter((r) => r.locTokens.size === tokens.length && has(r.locTokens, tokens));
  if (exactLoc.length) return { ids: exactLoc.map((r) => r.id), label: exactLoc[0].loc };
  const park = (toks: string[]) => {
    const hits = rows.filter((r) => has(r.unitTokens, toks));
    if (!toks.length || !hits.length) return null;
    const fewest = Math.min(...hits.map((r) => r.unitTokens.size));
    const units = uniq(hits.filter((r) => r.unitTokens.size === fewest).map((r) => r.unit));
    return units.length === 1 ? rows.filter((r) => r.unit === units[0]) : null;
  };
  const whole = park(tokens);
  if (whole) return { ids: whole.map((r) => r.id), label: whole[0].unit };
  const { base, tail } = splitName(part);
  const parent = tail ? park(nameTokens(base)) : null;
  if (!parent) return null;
  if (parent.length === 1) return { ids: [parent[0].id], label: parent[0].loc || parent[0].unit };
  const near = new Set((await arcgisNear<Record<string, any>>(SERVICES.padusFee, pt, 3000, 'OBJECTID', 300)).map((a) => Number(a.OBJECTID)));
  const close = parent.filter((r) => near.has(r.id));
  return close.length ? { ids: close.map((r) => r.id), label: close[0].loc || close[0].unit } : null;
}

/** The PAD-US outline of a state park or state forest, found by name ("Inks Lake/Longhorn Caverns SP" takes both parks). */
async function padusBoundary(name: string, kind: AreaKind, pt: [number, number]): Promise<Boundary | null> {
  const found: { ids: number[]; label: string }[] = [];
  for (const part of name.split(/\s*\/\s*/)) {
    const hit = await padusPart(part, kind, pt);
    if (hit) found.push(hit);
  }
  if (!found.length) return null;
  const ids = uniq(found.flatMap((f) => f.ids)).sort((a, b) => a - b);
  const feats = await arcgisQuery<Record<string, any>>(SERVICES.padusFee, {
    where: `OBJECTID IN (${ids.join(',')})`,
    outFields: 'OBJECTID',
    maxAllowableOffset: 0.0001,
    batchSize: 20,
    throttleMs: 1100,
  });
  const geom = dissolve(feats.map((f) => toPolygonal(f.geometry)).filter((g): g is Polygonal => !!g));
  if (!geom) return null;
  const label = uniq(found.map((f) => f.label)).join(' + ');
  const km = turf.booleanPointInPolygon(turf.point(pt), turf.feature(geom)) ? 0 : turf.pointToPolygonDistance(turf.point(pt), turf.feature(geom) as any, { units: 'kilometers' });
  if (km > 25) log(`  note: TPWD map point for ${name} is ${Math.round(km)} km from the PAD-US outline (${label}); using the outline`);
  return { geom: roundGeom(geom), key: ids.join(','), label };
}

function profile(kind: AreaKind, name: string): { category: Category; agencies: Agency[]; manager: string } {
  switch (kind) {
    case 'park':
      return { category: 'state-park', agencies: ['TPWD'], manager: 'Texas Parks & Wildlife Department (state parks)' };
    case 'stateForest':
      return { category: 'phl', agencies: ['TPWD', 'TFS'], manager: 'TPWD drawn hunts on Texas A&M Forest Service land' };
    case 'private':
      return { category: 'phl', agencies: ['TPWD', 'PRIVATE'], manager: 'TPWD drawn hunts on leased private land' };
    case 'wma':
      return { category: 'wma', agencies: ['TPWD'], manager: 'Texas Parks & Wildlife Department' };
    case 'nwr':
      return { category: 'refuge', agencies: ['USFWS', 'TPWD'], manager: 'U.S. Fish & Wildlife Service (TPWD drawn hunts)' };
    default: {
      const city = /\bCity of ([A-Z][A-Za-z.' ]+?)\b(?:\s+[-–]|$)/.exec(name)?.[1];
      return city
        ? { category: 'phl', agencies: ['TPWD', 'LOCAL'], manager: `TPWD drawn hunts on City of ${city} land` }
        : { category: 'phl', agencies: ['TPWD'], manager: 'TPWD drawn hunts' };
    }
  }
}

export function speciesOfHunts(hunts: DrawnHunt[]): Species[] {
  return sortSpecies(speciesIn(hunts.map((h) => [h.title, ...(h.bag ?? [])].join(' ')).join(' ')));
}

const DRAW_SUMMARY = 'Hunting here is by TPWD drawn hunt only: apply in the TPWD Public Hunting Drawing System (see the Drawn hunts tab).';

function newLand(area: DrawnArea, kind: AreaKind, pt: [number, number], boundary: Boundary | null, withheld: boolean): LandFeature {
  const prof = profile(kind, area.name);
  const geom: Polygonal | Point = boundary?.geom ?? roundGeom<Point>({ type: 'Point', coordinates: pt });
  const species = speciesOfHunts(area.hunts);
  const notes: string[] = [];
  if (kind === 'private') notes.push('Private land leased by TPWD for drawn hunts. Only drawn hunters may enter, on their hunt dates.');
  const notice = area.notice?.replace(/^Marker does not indicate (the )?specific hunt area\.?\s*/i, '');
  if (notice) notes.push(notice);
  return {
    type: 'Feature',
    geometry: geom,
    properties: {
      id: `tpwd-draw-${area.code.toLowerCase()}`,
      name: area.name,
      category: prof.category,
      agencies: prof.agencies,
      manager: prof.manager,
      status: 'limited',
      access: ['draw'],
      permitSummary:
        kind === 'private'
          ? 'Hunting is by TPWD drawn hunt only: apply in the TPWD Public Hunting Drawing System (see the Drawn hunts tab). Drawn hunters get the ranch location and directions.'
          : DRAW_SUMMARY,
      species,
      speciesSource: species.length ? `TPWD ${SEASON} drawn hunts` : undefined,
      notes,
      acres: geom.type === 'Point' ? undefined : Math.round(acresOf(geom)),
      counties: [],
      center: labelPoint(geom),
      bbox: bboxOf(geom),
      links: [
        { label: `TPWD drawn hunts: ${area.name}`, url: area.url },
        { label: 'TPWD Public Hunt Drawings', url: DRAWN_URL },
      ],
      source: boundary ? `USGS PAD-US 4.1 (${boundary.label})` : 'TPWD drawn-hunt map point',
      approximate: geom.type === 'Point' || undefined,
      locationWithheld: withheld || undefined,
      drawn: [area.code],
    },
  };
}

function attach(land: LandFeature, area: DrawnArea, species: Species[]) {
  const p = land.properties;
  p.drawn = uniq([...(p.drawn ?? []), area.code]);
  if (!p.access.includes('draw')) p.access.push('draw');
  if (p.status === 'unknown' || p.status === 'closed') {
    p.status = 'limited';
    p.permitSummary = `Not part of the ${SEASON} Annual Public Hunting program. ${DRAW_SUMMARY}`;
    p.notes = (p.notes ?? []).filter((n) => !/drawn-hunt catalog/i.test(n));
  } else if (!/draw/i.test(p.permitSummary)) {
    p.permitSummary = `${p.permitSummary} TPWD also holds drawn hunts here (see the Drawn hunts tab).`;
  }
  if (!p.species.length && species.length) {
    p.species = species;
    p.speciesSource = `TPWD ${SEASON} drawn hunts`;
  }
  if (!p.links.some((l) => l.url === area.url)) p.links.push({ label: `TPWD drawn hunts: ${area.name}`, url: area.url });
}

function addSeason(into: HarvestSeason, s: HarvestSeason) {
  into.hunts += s.hunts;
  into.hunters += s.hunters;
  into.successful += s.successful;
  for (const [k, v] of Object.entries(s.harvest)) into.harvest[k as Species] = (into.harvest[k as Species] ?? 0) + v;
}

// ---------------------------------------------------------------------------

interface AreaFeature {
  id: string;
  properties: { name: string; notice: string | null; categories: string | null };
  geometry: { type: 'Point'; coordinates: [string | number, string | number] } | null;
}

export interface DrawnResult {
  newLands: LandFeature[];
  file: DrawnHuntsFile;
  counts: { areas: number; hunts: number; matched: number; created: number };
}

/**
 * Load this season's drawn hunts and past results, link every area to a land
 * (adding lands where needed) and return the data file for the app.
 * Matched lands are updated in place.
 */
export async function loadDrawnHunts(lands: LandFeature[]): Promise<DrawnResult> {
  log('TPWD drawn hunts');
  const list = await fetchJson<{ features: AreaFeature[] }>(`${BASE}/map-areas.php?huntyear=${HUNT_YEAR}`);
  const features = (list.features ?? []).filter((f) => /^[A-Za-z0-9]+$/.test(String(f.id)));
  if (features.length < 50) throw new Error(`Only ${features.length} drawn-hunt areas were listed`);

  const history = new Map<string, HarvestSeason[]>();
  for (const season of HARVEST_SEASONS) {
    try {
      for (const [area, s] of parseHarvest(await fetchText(harvestUrl(season)), season)) {
        const key = harvestKey(area);
        const seasons = history.get(key) ?? [];
        const same = seasons.find((x) => x.season === season);
        if (same) addSeason(same, s);
        else seasons.push(s);
        history.set(key, seasons);
      }
    } catch (err) {
      log(`  ! harvest ${season}: ${String(err).slice(0, 160)}`);
    }
  }

  const areas: Record<string, DrawnArea> = {};
  const placed: { area: DrawnArea; kind: AreaKind; pt?: [number, number]; vague: boolean }[] = [];
  let hunts = 0;
  for (const f of features) {
    const code = String(f.id);
    const name = htmlText(f.properties.name ?? code);
    const notice = f.properties.notice ? htmlText(f.properties.notice) : undefined;
    const cats = String(f.properties.categories ?? '').split(',').map((c) => c.trim()).filter(Boolean);
    const lon = Number(f.geometry?.coordinates?.[0]);
    const lat = Number(f.geometry?.coordinates?.[1]);
    const pt: [number, number] | undefined = Number.isFinite(lon) && Number.isFinite(lat) && lon < -93 && lon > -107 && lat > 25 && lat < 37 ? [lon, lat] : undefined;
    let parsed: DrawnHunt[] = [];
    try {
      parsed = parseAreaPage(await fetchText(areaUrl(code), { throttleMs: 400 }));
    } catch (err) {
      log(`  ! ${code} ${name}: ${String(err).slice(0, 160)}`);
    }
    if (!parsed.length) log(`  ! no hunts parsed for ${code} ${name}`);
    hunts += parsed.length;
    const area: DrawnArea = { code, name, url: areaUrl(code), notice, hunts: parsed };
    areas[code] = area;
    placed.push({ area, kind: areaKind(name, cats), pt, vague: /Marker does not indicate/i.test(notice ?? '') });
  }
  if (unknownHeaders.size) log(`  data blocks not used: ${[...unknownHeaders].join(', ')}`);

  // Harvest history by the area's name. A unit reported on its own ("Gene Howe
  // WMA - Pat Murphy Unit") folds into its area when it is not an area itself.
  const areaKeys = new Set(placed.map((p) => harvestKey(p.area.name)));
  const used = new Set<string>();
  for (const { area } of placed) {
    const key = harvestKey(area.name);
    const merged: HarvestSeason[] = [];
    for (const [k, seasons] of history) {
      if (k !== key && !(k.startsWith(`${key} `) && !areaKeys.has(k))) continue;
      used.add(k);
      for (const s of seasons) {
        const same = merged.find((x) => x.season === s.season);
        if (same) addSeason(same, s);
        else merged.push({ ...s, harvest: { ...s.harvest } });
      }
    }
    if (merged.length) area.history = merged.sort((a, b) => b.season.localeCompare(a.season));
  }
  const unusedHistory = [...history.keys()].filter((k) => !used.has(k));
  if (unusedHistory.length) log(`  harvest areas with no current drawn hunts: ${unusedHistory.length}`);

  // Link areas to lands, then make lands for the rest.
  const cands = candidatesFor(lands);
  const matches = placed.map((p) => ({ ...p, lands: matchArea({ name: p.area.name, kind: p.kind, point: p.pt, vague: p.vague }, cands) }));
  const newLands: LandFeature[] = [];
  const byBoundary = new Map<string, LandFeature>();
  let matched = 0;
  for (const m of matches) {
    const species = speciesOfHunts(m.area.hunts);
    if (m.lands.length) {
      matched++;
      for (const l of m.lands) attach(l, m.area, species);
      log(`  ${m.area.code} ${m.area.name} → ${m.lands.map((l) => l.properties.name).join(' + ')}`);
      continue;
    }
    if (!m.pt) {
      log(`  ! ${m.area.code} ${m.area.name}: no land and no map point`);
      continue;
    }
    const withheld = m.kind === 'private' || m.vague;
    let boundary: Boundary | null = null;
    if (!withheld && (m.kind === 'park' || m.kind === 'stateForest')) {
      try {
        boundary = await padusBoundary(m.area.name, m.kind, m.pt);
      } catch (err) {
        log(`  ! PAD-US lookup for ${m.area.name}: ${String(err).slice(0, 120)}`);
      }
    }
    const twin = boundary ? byBoundary.get(boundary.key) : undefined;
    if (twin) {
      // Two TPWD areas in one park outline (a park and its annex, or the units
      // of Choke Canyon SP) share the land, named for the park.
      attach(twin, m.area, species);
      const { base, tail } = splitName(twin.properties.name);
      if (tail) twin.properties.name = base;
      log(`  ${m.area.code} ${m.area.name} → ${twin.properties.name} (same boundary)`);
      continue;
    }
    const land = newLand(m.area, m.kind, m.pt, boundary, withheld);
    if (boundary) byBoundary.set(boundary.key, land);
    newLands.push(land);
    log(`  ${m.area.code} ${m.area.name} → new ${land.properties.category} land (${boundary ? `PAD-US: ${boundary.label}` : withheld ? 'general area' : 'point'})`);
  }

  const file: DrawnHuntsFile = { season: SEASON, retrieved: new Date().toISOString().slice(0, 10), areas };
  log(`  ${features.length} areas, ${hunts} hunts: ${matched} on lands already mapped, ${newLands.length} new lands`);
  return { newLands, file, counts: { areas: features.length, hunts, matched, created: newLands.length } };
}
