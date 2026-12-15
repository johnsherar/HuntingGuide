/**
 * Legal hunting methods (rifle, shotgun, muzzleloader, archery, air gun) for each game group on each land.
 *
 * Three sources, most specific first:
 *  1. TPWD drawn hunts: each hunt lists its "means allowed".
 *  2. Area rules: the weapons line, the notes and the legal-game labels (TPWD map booklet,
 *     Corps and federal guides), read with the patterns below.
 *  3. Texas statewide means and methods, when the area names no restriction.
 *
 * The result is a guide for finding places to hunt, not a statement of the law: the detail panel
 * says which entries are state-law defaults, and the area rules always win.
 */
import type { DrawnArea, DrawnHunt, LandProps, MeansEntry, Method, Species } from '../../src/types.ts';
import { METHODS } from '../../src/types.ts';
import { sortSpecies, speciesIn } from './species.ts';

/**
 * Texas means and methods by game group, where an area adds no rule of its own.
 * Migratory birds: shotgun or archery only (federal and state rules). Game animals and
 * upland birds: any legal firearm or archery. Air guns: squirrels, rabbits and hares, and
 * feral hogs and predators (not game animals). Alligators have their own special means
 * (hook and line, snares and so on) and are left out.
 * Drawn-hunt means are also clipped to this table, so a multi-species hunt that allows
 * rimfire rifles for squirrels does not put rifles on its doves.
 */
export const STATE_DEFAULT: Record<Species, Method[]> = {
  deer: ['rifle', 'shotgun', 'muzzleloader', 'archery'],
  turkey: ['rifle', 'shotgun', 'muzzleloader', 'archery'],
  hog: ['rifle', 'shotgun', 'muzzleloader', 'archery', 'airgun'],
  javelina: ['rifle', 'shotgun', 'muzzleloader', 'archery'],
  pronghorn: ['rifle', 'shotgun', 'muzzleloader', 'archery'],
  exotic: ['rifle', 'shotgun', 'muzzleloader', 'archery'],
  predator: ['rifle', 'shotgun', 'muzzleloader', 'archery', 'airgun'],
  upland: ['rifle', 'shotgun', 'muzzleloader', 'archery'],
  small: ['rifle', 'shotgun', 'muzzleloader', 'archery', 'airgun'],
  dove: ['shotgun', 'archery'],
  waterfowl: ['shotgun', 'archery'],
  migratory: ['shotgun', 'archery'],
  alligator: [],
};

const BIRDS: Species[] = ['turkey', 'dove', 'waterfowl', 'upland', 'migratory'];
/** Rimfire rifles are legal for small game and furbearers, not for deer and other big game. */
const RIMFIRE_GAME: Species[] = ['small', 'predator'];

const sortMethods = (list: Iterable<Method>): Method[] => {
  const s = new Set(list);
  return METHODS.filter((m) => s.has(m));
};

/** Methods named in a piece of text ("All Archery Equipment Centerfire Rifles" → archery, rifle). */
export function methodsIn(text: string): Method[] {
  const t = text.toLowerCase();
  const out = new Set<Method>();
  if (/\b(archery|bows?|crossbows?|arrow ?guns?)\b/.test(t)) out.add('archery');
  if (/\bshot ?guns?\b|\bbuckshot\b|\bslugs?\b/.test(t)) out.add('shotgun');
  if (/\bmuzzle ?loaders?\b/.test(t)) out.add('muzzleloader');
  if (/\bair ?(guns?|rifles?)\b|\bairguns?\b/.test(t)) out.add('airgun');
  // "Rifles", "centerfire", "rimfire", but not "air rifles" or "no rifles".
  const rifle = t.replace(/\bair ?rifles?\b/g, '').replace(/\bno rifles?\b|\brifles? (and handguns )?prohibited\b/g, '');
  if (/\b(rifles?|centerfire|rimfire|handguns?|pistols?)\b/.test(rifle)) out.add('rifle');
  return sortMethods(out);
}

type Table = Map<Species, { m: Set<Method>; touched: boolean }>;

function restrict(table: Table, species: readonly Species[], allowed: readonly Method[]) {
  for (const sp of species) {
    const e = table.get(sp);
    if (!e) continue;
    e.m = new Set([...e.m].filter((m) => allowed.includes(m)));
    e.touched = true;
  }
}

function add(table: Table, species: readonly Species[], methods: readonly Method[]) {
  for (const sp of species) {
    const e = table.get(sp);
    if (!e) continue;
    for (const m of methods) e.m.add(m);
    e.touched = true;
  }
}

function remove(table: Table, method: Method) {
  for (const e of table.values()) {
    if (e.m.delete(method)) e.touched = true;
  }
}

/** Game groups a firearm rule in this sentence applies to. */
function scopeOf(s: string, all: Species[]): Species[] {
  if (/except (for )?(general season )?feral hogs?/.test(s)) return all.filter((x) => x !== 'hog');
  if (/game bird hunts/.test(s)) return all.filter((x) => BIRDS.includes(x));
  if (/small game and feral hog/.test(s)) return all.filter((x) => x === 'small' || x === 'hog');
  return all;
}

/**
 * Apply one area's written rules to its table. Each sentence or ";"-clause is read on its own.
 * The patterns cover the wording used in the TPWD map booklet and the Corps and federal guides.
 */
export function applyRules(table: Table, texts: string[]) {
  const all = [...table.keys()];
  const sentences = texts
    .flatMap((t) => t.split(/(?<=\.)\s*|;\s*/))
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  let riflesAllowed = false;
  for (const s of sentences) if (/\brifles allowed\b/.test(s)) riflesAllowed = true;

  for (const s of sentences) {
    let m: RegExpMatchArray | null;
    // "Archery only for: Deer, Feral hog." / "Bows only for white-tailed deer, javelina ..."
    if ((m = s.match(/^(archery|bows) only for:?\s*(.+)$/))) {
      restrict(table, speciesIn(m[2]), ['archery']);
      continue;
    }
    // Legal-game labels: "Archery Only White-tailed Deer Season", "Shotgun and Archery Only Spring Turkey".
    if ((m = s.match(/^(.+?) only (.+)$/)) && methodsIn(m[1]).length && !speciesIn(m[1]).length && speciesIn(m[2]).length) {
      restrict(table, speciesIn(m[2]), methodsIn(m[1]));
      continue;
    }
    // "Deer and feral hog: archery only." / "Feral hogs: archery, year-round ..."
    if ((m = s.match(/^([^:]+):\s*(.+)$/)) && speciesIn(m[1]).length && !methodsIn(m[1]).length && methodsIn(m[2]).length) {
      restrict(table, speciesIn(m[1]), methodsIn(m[2]));
      continue;
    }
    // "Feral hogs north of SH 34 only, archery or shotgun slugs."
    if ((m = s.match(/^([^,]+) only, (.+)$/)) && speciesIn(m[1]).length && methodsIn(m[2]).length) {
      restrict(table, speciesIn(m[1]), methodsIn(m[2]));
      continue;
    }
    // "Shotguns ..., air rifles and archery equipment may be used for squirrels, rabbits, and hares."
    // "Air Rifles are legal means for squirrel, rabbits, hares, and raccoons."
    if ((m = s.match(/^(.+?) (?:may be used for|are legal means for)(?: hunting)? (.+)$/)) && !/the only|only legal/.test(m[1])) {
      const methods = methodsIn(m[1]);
      const species = speciesIn(m[2]);
      if (methods.length > 1) restrict(table, species, methods);
      else add(table, species, methods);
      continue;
    }
    // "Shotguns with birdshot for dove, quail, ducks and rabbit."
    if ((m = s.match(/^((?:shotguns?|rifles?|muzzleloaders?|archery)[^.]*?) for (.+)$/)) && speciesIn(m[2]).length) {
      restrict(table, speciesIn(m[2]), methodsIn(m[1]));
      continue;
    }
    // "Only lawful archery equipment may be used or possessed during these hunts."
    if (/only lawful archery/.test(s)) {
      restrict(table, all, ['archery']);
      continue;
    }
    // "Shotguns are the only (legal) means ...", "Shotguns with ... are the legal means ..."
    if (/(only|the) (legal )?means\b|only means allowed/.test(s) && methodsIn(s).length) {
      restrict(table, scopeOf(s, all), methodsIn(s));
      continue;
    }
    // "Shotguns are the only firearms ...", "Firearms (are) restricted to shotguns ...", "Shotguns only."
    if (/only firearms|firearms (are )?restricted to|shotguns? only\b/.test(s)) {
      const scope = scopeOf(s, all);
      const named = methodsIn(s).filter((x) => x !== 'rifle' && x !== 'airgun');
      restrict(table, scope, [...named, 'archery']);
      // "shotguns and rimfire (rifles) only": rimfire stays legal for small game and furbearers.
      if (/rimfire/.test(s)) add(table, scope.filter((x) => RIMFIRE_GAME.includes(x)), ['rifle']);
      continue;
    }
    // Prohibitions.
    if (/\bno rifles?\b|rifles? and handguns prohibited/.test(s)) remove(table, 'rifle');
    if (/rifles only where a lake allows/.test(s) && !riflesAllowed) remove(table, 'rifle');
    if (/\bno [^.]*\bair guns\b/.test(s)) remove(table, 'airgun');
  }
}

/** Game groups and methods of one drawn hunt (methods are empty when the hunt does not list them). */
export function drawnHuntMeans(h: DrawnHunt): { species: Species[]; methods: Method[] } {
  const species = sortSpecies(speciesIn([h.title, ...(h.bag ?? [])].join(' ')));
  let methods = h.meansAllowed ? methodsIn(h.meansAllowed) : [];
  if (!methods.length) {
    if (/archery/i.test(h.title)) methods = ['archery'];
    else if (/muzzleloader/i.test(h.title)) methods = ['muzzleloader'];
  }
  return { species, methods };
}

/**
 * The method table for one land.
 * Lands with drawn hunts only (status "limited" with drawn areas) use the drawn hunts alone;
 * every other open land starts from its species list and the state defaults.
 */
export function landMeans(p: LandProps, drawnAreas: DrawnArea[]): MeansEntry[] {
  if (p.status === 'closed') return [];
  const general = p.status !== 'limited' || !p.drawn?.length;

  // Area rules over the state defaults, for every species that can be hunted here.
  const table: Table = new Map();
  const hunts = drawnAreas.flatMap((a) => a.hunts).map(drawnHuntMeans);
  const allSpecies = sortSpecies([...p.species, ...hunts.flatMap((h) => h.species)]);
  for (const sp of allSpecies) table.set(sp, { m: new Set(STATE_DEFAULT[sp]), touched: false });
  const texts = [p.weapons ?? '', ...(p.notes ?? []), ...(p.legalGame ?? []).map((g) => g.label)];
  applyRules(table, texts);

  const out = new Map<Species, { m: Set<Method>; basis: MeansEntry['basis'] }>();
  if (general) {
    for (const sp of p.species) {
      const e = table.get(sp)!;
      out.set(sp, { m: new Set(e.m), basis: e.touched ? 'area' : 'state' });
    }
  }
  for (const h of hunts) {
    for (const sp of h.species) {
      // A hunt that lists no means: state law (TPWD lists means for its restricted hunts).
      const listed = h.methods.filter((m) => STATE_DEFAULT[sp].includes(m));
      const methods = listed.length ? listed : STATE_DEFAULT[sp];
      const cur = out.get(sp);
      if (cur) {
        for (const m of methods) cur.m.add(m);
        if (!listed.length) cur.basis = 'state';
      } else out.set(sp, { m: new Set(methods), basis: listed.length ? 'drawn' : 'state' });
    }
  }
  out.delete('alligator');
  return sortSpecies(out.keys())
    .map((sp) => ({ sp, m: sortMethods(out.get(sp)!.m), basis: out.get(sp)!.basis }))
    .filter((e) => e.m.length > 0);
}
