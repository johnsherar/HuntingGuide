import type { Species } from '../../src/types.ts';

/** Keyword patterns used to map free-text legal-game labels to filterable species groups. */
export const SPECIES_PATTERNS: [Species, RegExp][] = [
  ['deer', /\b(deer|white-?tailed|whitetails?|bucks?|does(?!\s+not\b)|antlerless|antlered)\b/i],
  ['turkey', /\bturkeys?\b/i],
  ['hog', /\b(feral )?(hogs?|swine|pigs?)\b/i],
  ['dove', /\b(doves?|pigeons?)\b/i],
  ['waterfowl', /\b(waterfowl|ducks?|geese|goose|teal|coots?|mergansers?)\b/i],
  ['upland', /\b(quail|pheasants?|chachalacas?|bobwhites?)\b/i],
  ['small', /\b(squirrels?|rabbits?|hares?|cottontails?)\b/i],
  ['migratory', /\b(woodcock|snipe|rails?|gallinules?|cranes?|moorhens?)\b/i],
  ['javelina', /\bjavelinas?\b/i],
  ['pronghorn', /\bpronghorns?\b/i],
  ['exotic', /\b(exotics?|aoudad|nilgai|axis|blackbuck|sika|fallow|oryx|gemsbok|barbary)\b/i],
  ['alligator', /\balligators?\b/i],
  ['predator', /\b(coyotes?|raccoons?|bobcats?|fox(es)?|furbearers?|nutria|beavers?|opossums?|predators?)\b/i],
];

export function speciesIn(text: string): Species[] {
  const out: Species[] = [];
  for (const [sp, re] of SPECIES_PATTERNS) if (re.test(text)) out.push(sp);
  return out;
}

export const SPECIES_ORDER: Species[] = SPECIES_PATTERNS.map(([s]) => s);

export function sortSpecies(list: Iterable<Species>): Species[] {
  const set = new Set(list);
  return SPECIES_ORDER.filter((s) => set.has(s));
}

/**
 * Species normally available where "all game legal in the county" applies.
 * Used only when an agency says hunting follows the Texas Outdoor Annual for the county.
 */
export const EAST_TX_ALL_GAME: Species[] = ['deer', 'turkey', 'hog', 'dove', 'waterfowl', 'upland', 'small', 'migratory', 'predator'];
