import { describe, expect, it } from 'vitest';
import { drawnHuntMeans, landMeans, methodsIn } from '../../scripts/build-data/means.ts';
import type { DrawnArea, LandProps, MeansEntry, Species } from '../../src/types.ts';
import { land } from '../fixtures.ts';

const props = (p: Partial<LandProps>): LandProps => land({ id: 'x', ...p }).properties;
const table = (m: MeansEntry[]) => Object.fromEntries(m.map((e) => [e.sp, `${e.m.join('+')} (${e.basis})`]));
const area = (hunts: { title: string; meansAllowed?: string; bag?: string[] }[]): DrawnArea => ({
  code: 'AA',
  name: 'Area',
  url: '',
  hunts: hunts.map((h) => ({ code: 'H', dates: [], ...h })),
});

describe('methodsIn', () => {
  it('reads TPWD means-allowed lists', () => {
    expect(methodsIn('All Archery Equipment Centerfire Rifles Muzzleloaders Shotguns with Slugs')).toEqual([
      'rifle',
      'shotgun',
      'muzzleloader',
      'archery',
    ]);
    expect(methodsIn('Airguns Rimfire Shotguns')).toEqual(['rifle', 'shotgun', 'airgun']);
    expect(methodsIn('All Archery Equipment Crossbows')).toEqual(['archery']);
  });

  it('does not count air rifles or banned rifles as rifles', () => {
    expect(methodsIn('air rifles of .177 caliber')).toEqual(['airgun']);
    expect(methodsIn('Rifles and handguns prohibited.')).toEqual([]);
  });
});

describe('landMeans: area rules', () => {
  const sp: Species[] = ['deer', 'hog', 'dove', 'small'];

  it('uses Texas law when the area has no rule', () => {
    expect(table(landMeans(props({ species: ['deer', 'dove'] }), []))).toEqual({
      deer: 'rifle+shotgun+muzzleloader+archery (state)',
      dove: 'shotgun+archery (state)',
    });
  });

  it('limits firearms to shotguns but keeps archery', () => {
    const t = table(landMeans(props({ species: sp, weapons: 'Shotguns are the only firearms that may be used or possessed during these hunts.' }), []));
    expect(t).toEqual({
      deer: 'shotgun+archery (area)',
      hog: 'shotgun+archery (area)',
      dove: 'shotgun+archery (area)',
      small: 'shotgun+archery (area)',
    });
  });

  it('limits every game to shotguns when they are the only means', () => {
    const t = table(landMeans(props({ species: ['dove', 'small'], notes: ['Shotguns are the only means allowed; NO SLUGS.'] }), []));
    expect(t).toEqual({ dove: 'shotgun (area)', small: 'shotgun (area)' });
  });

  it('reads archery-only rules for named game', () => {
    const t = table(landMeans(props({ species: sp, notes: ['Archery only for: Deer, Feral hog.'] }), []));
    expect(t.deer).toBe('archery (area)');
    expect(t.hog).toBe('archery (area)');
    expect(t.dove).toBe('shotgun+archery (state)');
    const label = table(landMeans(props({ species: ['turkey'], legalGame: [{ label: 'Shotgun and Archery Only Spring Turkey', text: '' }] }), []));
    expect(label.turkey).toBe('shotgun+archery (area)');
  });

  it('keeps hogs out of a shotgun rule that excepts them', () => {
    const t = table(
      landMeans(props({ species: ['deer', 'hog'], weapons: 'Except for feral hog hunts, firearms are restricted to shotguns with non-toxic shot.' }), []),
    );
    expect(t.deer).toBe('shotgun+archery (area)');
    expect(t.hog).toBe('rifle+shotgun+muzzleloader+archery+airgun (state)');
  });

  it('allows rimfire and air rifles for small game only', () => {
    const t = table(
      landMeans(
        props({
          species: ['deer', 'small'],
          weapons: 'Firearms are restricted to shotguns and rimfire rifles only. Air rifles may be used for hunting squirrels, rabbits and hares only.',
        }),
        [],
      ),
    );
    expect(t).toEqual({ deer: 'shotgun+archery (area)', small: 'rifle+shotgun+archery+airgun (area)' });
  });

  it('applies the Corps Fort Worth District rifle ban unless the lake allows rifles', () => {
    const note = 'Fort Worth District rules: no pistols, buckshot or air guns; rifles only where a lake allows them (Lake O’ the Pines, Wright Patman).';
    expect(table(landMeans(props({ species: ['deer'], notes: [note] }), [])).deer).toBe('shotgun+muzzleloader+archery (area)');
    const allowed = landMeans(props({ species: ['deer', 'small'], notes: [note], weapons: 'Rifles allowed except east of US 59; muzzleloaders allowed.' }), []);
    expect(table(allowed)).toEqual({ deer: 'rifle+shotgun+muzzleloader+archery (state)', small: 'rifle+shotgun+muzzleloader+archery (area)' });
  });

  it('reads game-by-game rules', () => {
    const t = table(
      landMeans(
        props({
          species: ['deer', 'dove', 'upland'],
          weapons:
            'Bows only for white-tailed deer, javelina, turkey, feral hog and exotics; shotguns with birdshot for dove, quail, ducks and rabbit. Rifles and handguns prohibited.',
        }),
        [],
      ),
    );
    expect(t).toEqual({ deer: 'archery (area)', dove: 'shotgun (area)', upland: 'shotgun (area)' });
    expect(table(landMeans(props({ species: ['hog'], weapons: 'Feral hogs north of SH 34 only, archery or shotgun slugs.' }), [])).hog).toBe(
      'shotgun+archery (area)',
    );
  });

  it('leaves out closed land and alligators', () => {
    expect(landMeans(props({ status: 'closed', species: ['deer'] }), [])).toEqual([]);
    expect(landMeans(props({ species: ['alligator'] }), [])).toEqual([]);
  });
});

describe('landMeans: drawn hunts', () => {
  it('uses only the drawn hunts on draw-only land', () => {
    const p = props({ status: 'limited', drawn: ['AA'], species: ['deer'] });
    const t = table(landMeans(p, [area([{ title: 'Archery Deer', meansAllowed: 'All Archery Equipment' }])]));
    expect(t).toEqual({ deer: 'archery (drawn)' });
  });

  it('adds drawn-hunt methods to open land and keeps each to what state law allows', () => {
    const p = props({ species: ['dove'], notes: ['Shotguns are the only means allowed.'], drawn: ['AA'] });
    const t = table(
      landMeans(p, [
        area([
          { title: 'E-Postcard Multi-Species', meansAllowed: 'Airguns Rimfire Shotguns', bag: ['Daily Squirrel', 'Daily Dove'] },
          { title: 'Gun Deer - Either Sex', bag: ['One White-tailed Deer'] },
        ]),
      ]),
    );
    expect(t).toEqual({
      deer: 'rifle+shotgun+muzzleloader+archery (state)',
      dove: 'shotgun (area)',
      small: 'rifle+shotgun+airgun (drawn)',
    });
  });

  it('takes methods from the hunt title when TPWD lists none', () => {
    expect(drawnHuntMeans({ code: 'X', title: 'National Refuge Muzzleloader Deer', dates: [] })).toEqual({ species: ['deer'], methods: ['muzzleloader'] });
  });
});
