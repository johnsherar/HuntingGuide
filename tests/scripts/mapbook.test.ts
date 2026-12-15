import { describe, expect, it } from 'vitest';
import { parseMapbookText } from '../../scripts/build-data/mapbook.ts';
import { sortSpecies, speciesIn } from '../../scripts/build-data/species.ts';

// Text as unpdf extracts it from a TPWD map booklet page: the legal game block
// is mixed with map legend entries and road labels.
const PAGE = `
SOMERVILLE PUBLIC HUNTING LANDS
Unit #711
3,180 acres
Burleson County
LEGAL GAME • 2026-27
Archery Only White-tailed Deer: Oct. 3-Nov. 6 and Nov. 14-29 (either sex).
Bag limit - 3 deer.
Feral Hog: No closed season (no bag limit).
Squirrel: Jan. 4-Aug. 31.
Dove: Each day of Central Zone Dove Season.
Waterfowl: Each day of South Zone waterfowl season. Hunting of geese is prohibited.
Fishing: Allowed year round.
OSR Required Each Day.
Means Restrictions: Shotguns with shot no larger than #2 only;
archery equipment.
SPECIAL REGULATIONS: Hunting is permitted by permit only in the
Yegua Creek unit.
Public Hunting Area
Boat Ramp
FM 180
`;

describe('parseMapbookText', () => {
  const info = parseMapbookText(PAGE, 'https://example.com/711.pdf');

  it('reads the season and the legal game lines, skipping fishing and map labels', () => {
    expect(info.season).toBe('2026-27');
    expect(info.legalGame.map((e) => e.label)).toEqual(['Archery Only White-tailed Deer', 'Feral Hog', 'Squirrel', 'Dove', 'Waterfowl']);
    expect(info.legalGame[0].text).toBe('Oct. 3-Nov. 6 and Nov. 14-29 (either sex). Bag limit - 3 deer.');
  });

  it('derives species, marking those only open to archery', () => {
    expect(info.species).toEqual(['deer', 'hog', 'dove', 'waterfowl', 'small']);
    expect(info.archeryOnly).toEqual(['deer']);
  });

  it('collects on-site registration, means restrictions and special regulations', () => {
    expect(info.osr).toBe('OSR Required Each Day');
    expect(info.means).toBe('Shotguns with shot no larger than #2 only; archery equipment.');
    expect(info.specialRegs).toBe('Hunting is permitted by permit only in the Yegua Creek unit.');
    expect(info.mentionsDrawn).toBe(true);
    expect(info.url).toBe('https://example.com/711.pdf');
  });

  it('splits legal game lines that the PDF ran together', () => {
    const run = parseMapbookText(
      'LEGAL GAME\nFeral Hog: Archery Only; (no bag limit). Squirrel, Rabbits, Hares: Jan. 4-Aug. 31.\nPublic Hunting Area\nParking\nGate\n',
    );
    expect(run.legalGame).toEqual([
      { label: 'Feral Hog', text: 'Archery Only; (no bag limit).' },
      { label: 'Squirrel, Rabbits, Hares', text: 'Jan. 4-Aug. 31.' },
    ]);
    expect(run.archeryOnly).toEqual(['hog']);
  });

  it('returns nothing for a page without a legal game block', () => {
    const none = parseMapbookText('GENERAL INFORMATION\nCamping is allowed in designated areas.');
    expect(none.legalGame).toEqual([]);
    expect(none.species).toEqual([]);
    expect(none.mentionsDrawn).toBe(false);
  });
});

describe('species keywords', () => {
  it('maps free-text labels to game groups', () => {
    expect(speciesIn('Archery Only White-tailed Deer')).toEqual(['deer']);
    expect(speciesIn('Squirrel, Rabbits, Hares')).toEqual(['small']);
    expect(speciesIn('Furbearers and Predators')).toEqual(['predator']);
    expect(speciesIn('Woodcock, Snipe, Rails and Gallinules')).toEqual(['migratory']);
    expect(speciesIn('Aoudad and other exotics')).toEqual(['exotic']);
    expect(speciesIn('Ducks, Geese, Coots and Mergansers')).toEqual(['waterfowl']);
  });

  it('does not read "does not" as deer', () => {
    expect(speciesIn('Hunting does not open until noon')).toEqual([]);
    expect(speciesIn('Antlerless deer and does only')).toEqual(['deer']);
  });

  it('sorts groups in filter order', () => {
    expect(sortSpecies(['small', 'deer', 'waterfowl', 'deer'])).toEqual(['deer', 'waterfowl', 'small']);
  });
});
