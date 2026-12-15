/**
 * TPWD Public Hunting Lands Map Booklet parser.
 *
 * Every APH unit has a one/two page PDF in the annual map booklet with a
 * "LEGAL GAME • 2026-2027" block (species + season dates), On-Site
 * Registration (OSR) requirement and means/methods restrictions. These PDFs
 * contain real text, so we can extract the current season's rules directly
 * from the official source.
 */
import { extractText, getDocumentProxy } from 'unpdf';
import type { LegalGameEntry, Species } from '../../src/types.ts';
import { sortSpecies, speciesIn } from './species.ts';
import { fetchBinary, log } from './util.ts';

export const MAPBOOK_BASE = 'https://tpwd.texas.gov/huntwild/hunt/public/annual_public_hunting/resources/';

export interface MapbookInfo {
  url: string;
  legalGame: LegalGameEntry[];
  species: Species[];
  archeryOnly: Species[];
  osr?: string;
  means?: string;
  specialRegs?: string;
  mentionsDrawn: boolean;
  season?: string;
}

const TERMINATORS = /^(SPECIAL REGULATIONS|GENERAL USE|GENERAL INFORMATION|PROHIBITED|SPECIAL SEASON|ENTIRE AREA CLOSED|AREA CLOSED|SCHEDULE OF|IMPORTANT|NOTICE|ATTENTION)/i;
const LEGEND = new Set(
  [
    'public hunting area',
    'information / registration station',
    'information/registration station',
    'designated camping area',
    'water trough',
    'spring',
    'guzzler',
    'windmill',
    'designated public hunting road',
    'stream/bed',
    'dr',
    'fence',
    'boat ramp',
    'pond/lake',
    'no hunting area',
    'designated parking area',
    'designated access point',
    'waterfowl sanctuary',
    'approximate scale in miles',
    'parking',
    'gate',
    'road',
    'paved road',
    'unpaved road',
    'railroad',
    'levee',
    'canal',
    'marsh',
    'county line',
  ].map((s) => s.toLowerCase()),
);

function isNoise(line: string): boolean {
  const l = line.trim();
  if (!l) return true;
  const low = l.toLowerCase();
  if (LEGEND.has(low)) return true;
  if (/^[A-Z]$/.test(l)) return true;
  if (/^[\d\s.,]+$/.test(l)) return true;
  if (/^unit\s*#/i.test(l)) return true;
  if (/\bacres\.?$/i.test(l) && l.length < 30) return true;
  if (/\bCounty$/.test(l) && l.split(' ').length <= 3) return true;
  if (/^(To|US|FM|SH|CR|RR|IH|I-|Hwy|Highway)\s/i.test(l) && l.length < 30) return true;
  if (!/[.,:;()]/.test(l) && l.split(/\s+/).length === 1 && l.length < 15) return true;
  return false;
}

const LABEL_RE = /^([A-Z][A-Za-z0-9 ,'’&/\-()]{1,70}?):\s*(.*)$/;
/** Labels that name a part of the unit ("Upland Unit:", "North Area:") rather than a species. */
const AREA_LABEL = /\b(Unit|Area|Tract|Compartment|Pasture|Marsh|Island)\b/i;

export function parseMapbookText(text: string, url = ''): MapbookInfo {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const entries: LegalGameEntry[] = [];
  let osr: string | undefined;
  let means: string | undefined;
  let specialRegs: string | undefined;
  let season: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const header = lines[i];
    const m = header.match(/LEGAL GAME\s*[•·\-–]?\s*(\d{4}\s*[-–]\s*\d{2,4})?/i);
    if (!m) continue;
    if (m[1]) season = m[1].replace(/\s/g, '');
    let current: LegalGameEntry | null = null;
    let mode: 'game' | 'means' | 'regs' = 'game';
    let noiseRun = 0;
    let regsLines = 0;
    for (let j = i + 1; j < Math.min(lines.length, i + 80); j++) {
      const line = lines[j];
      if (/LEGAL GAME/i.test(line)) break;
      if (/^OSR\b/i.test(line)) {
        osr = line.replace(/\.$/, '');
        continue;
      }
      if (/^Means Restrictions?:/i.test(line)) {
        mode = 'means';
        means = line.replace(/^Means Restrictions?:\s*/i, '');
        current = null;
        continue;
      }
      if (/^SPECIAL REGULATIONS/i.test(line)) {
        mode = 'regs';
        specialRegs = line.replace(/^SPECIAL REGULATIONS:?\s*/i, '');
        regsLines = 1;
        current = null;
        continue;
      }
      if (TERMINATORS.test(line)) break;
      if (isNoise(line)) {
        noiseRun++;
        if (noiseRun >= 3 && (entries.length || means)) break;
        continue;
      }
      noiseRun = 0;
      const lm = line.match(LABEL_RE);
      const areaLabel = lm && AREA_LABEL.test(lm[1]) && !/^Means|^OSR|^Note/i.test(lm[1]);
      if (lm && (speciesIn(lm[1]).length || areaLabel || /^fishing$/i.test(lm[1].trim()))) {
        mode = 'game';
        if (/^fishing$/i.test(lm[1].trim())) {
          current = null;
          continue;
        }
        current = { label: lm[1].trim(), text: lm[2].trim() };
        entries.push(current);
        continue;
      }
      if (mode === 'means' && means !== undefined) {
        if (lm) break;
        means = `${means} ${line}`.trim();
        continue;
      }
      if (mode === 'regs' && specialRegs !== undefined) {
        if (regsLines++ > 8) break;
        specialRegs = `${specialRegs} ${line}`.trim();
        continue;
      }
      if (current) {
        // Continuation of the previous legal game line.
        current.text = `${current.text} ${line}`.trim();
      } else if (entries.length === 0 && /season|each day|concurrent/i.test(line)) {
        // Unlabeled general statement at the top of the block.
        current = { label: 'General', text: line };
        entries.push(current);
      }
    }
  }

  const split = splitEmbeddedLabels(entries);

  // Species: from labels; archery-only when a species only appears in archery entries.
  const all = new Set<Species>();
  const nonArchery = new Set<Species>();
  for (const e of split) {
    // Area labels ("Upland Unit:") carry their species in the text instead.
    const sp = speciesIn(e.label).length ? speciesIn(e.label) : speciesIn(e.text.replace(/hunting of [a-z ]+ is prohibited\.?/gi, ''));
    sp.forEach((s) => all.add(s));
    const archery = /archery/i.test(e.label) || /^archery only/i.test(e.text);
    if (!archery) sp.forEach((s) => nonArchery.add(s));
    if (!e.text) e.text = 'Dates and details are in the map booklet.';
  }
  const archeryOnly = [...all].filter((s) => !nonArchery.has(s));
  const mentionsDrawn = /drawn|special permit|e-?postcard|public hunt drawing|by permit only/i.test(text);

  return {
    url,
    legalGame: split,
    species: sortSpecies(all),
    archeryOnly: sortSpecies(archeryOnly),
    osr,
    means: means ? cleanText(means) : undefined,
    specialRegs: specialRegs ? cleanText(specialRegs) : undefined,
    mentionsDrawn,
    season,
  };
}

function cleanText(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/(\w)- (\w)/g, '$1-$2')
    .replace(/\.\./g, '.')
    .replace(/^[\s:;,.-]+/, '')
    .replace(/\s[A-Z]$/, '') // stray letter split from a wrapped word
    .trim();
}

/**
 * Booklet text sometimes runs two legal-game lines together, e.g.
 * "Archery Only; (no bag limit). Squirrel, Rabbits, Hares Furbearers and Predators: Archery ...".
 * Split those into separate entries when the embedded label names a species.
 */
function splitEmbeddedLabels(entries: LegalGameEntry[]): LegalGameEntry[] {
  const out: LegalGameEntry[] = [];
  const re = /(?:^|[.;)]\s+|\s)([A-Z][A-Za-z ,'’&/\-]{2,60}?):\s/g;
  for (const e of entries) {
    const text = e.text;
    const cuts: { idx: number; label: string; after: number }[] = [];
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      const label = m[1].trim();
      if (!speciesIn(label).length) continue;
      const idx = m.index + m[0].indexOf(m[1]);
      if (idx === 0) continue;
      cuts.push({ idx, label, after: m.index + m[0].length });
    }
    if (!cuts.length) {
      out.push({ label: e.label, text: cleanText(text) });
      continue;
    }
    out.push({ label: e.label, text: cleanText(text.slice(0, cuts[0].idx)) });
    cuts.forEach((c, i) => {
      const end = i + 1 < cuts.length ? cuts[i + 1].idx : text.length;
      out.push({ label: c.label, text: cleanText(text.slice(c.after, end)) });
    });
  }
  return out.filter((e) => e.text || e.label);
}

async function pdfText(buf: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(buf);
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join('\n') : text;
}

/** Try candidate PDF names in order; return parsed info from the first that exists. */
export async function loadMapbook(candidates: string[]): Promise<MapbookInfo | null> {
  const tried = new Set<string>();
  for (const c of candidates) {
    if (!c) continue;
    const file = c.replace(/^.*\//, '').trim();
    if (!file.toLowerCase().endsWith('.pdf') || tried.has(file.toLowerCase())) continue;
    tried.add(file.toLowerCase());
    const url = MAPBOOK_BASE + encodeURIComponent(file).replace(/%2F/g, '/');
    const buf = await fetchBinary(url, 'pdf', { throttleMs: 150 });
    if (!buf) continue;
    try {
      const text = await pdfText(buf);
      return parseMapbookText(text, url);
    } catch (err) {
      log(`  ! could not parse ${url}: ${String(err)}`);
      return { url, legalGame: [], species: [], archeryOnly: [], mentionsDrawn: false };
    }
  }
  return null;
}
