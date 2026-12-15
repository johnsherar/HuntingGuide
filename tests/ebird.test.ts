import { afterEach, describe, expect, it, vi } from 'vitest';
import { EbirdKeyError, ebirdRadiusKm, fetchGameBirds, fmtObsDate, gameGroup, isEbirdKey } from '../src/lib/ebird.ts';

describe('gameGroup', () => {
  it('sorts hunted birds into game groups', () => {
    expect(gameGroup('Anas platyrhynchos')).toBe('waterfowl');
    expect(gameGroup('Anas fulvigula')).toBe('waterfowl');
    expect(gameGroup('Dendrocygna autumnalis')).toBe('waterfowl');
    expect(gameGroup('Anser caerulescens')).toBe('waterfowl');
    expect(gameGroup('Fulica americana')).toBe('waterfowl');
    expect(gameGroup('Zenaida macroura')).toBe('dove');
    expect(gameGroup('Zenaida asiatica')).toBe('dove');
    expect(gameGroup('Streptopelia decaocto')).toBe('dove');
    expect(gameGroup('Antigone canadensis')).toBe('migratory');
    expect(gameGroup('Gallinago delicata')).toBe('migratory');
    expect(gameGroup('Rallus crepitans')).toBe('migratory');
    expect(gameGroup('Colinus virginianus')).toBe('upland');
    expect(gameGroup('Callipepla squamata')).toBe('upland');
    expect(gameGroup('Meleagris gallopavo')).toBe('turkey');
  });

  it('leaves out protected birds, including look-alikes', () => {
    for (const sci of [
      'Grus americana', // Whooping Crane
      'Columbina inca', // Inca Dove
      'Columbina passerina', // Common Ground Dove
      'Cyrtonyx montezumae', // Montezuma Quail
      'Tympanuchus pallidicinctus', // Lesser Prairie-Chicken
      'Laterallus jamaicensis', // Black Rail
      'Cairina moschata', // Muscovy Duck
      'Cygnus columbianus', // Tundra Swan
      'Patagioenas fasciata', // Band-tailed Pigeon
      'Anhinga anhinga',
    ]) {
      expect(gameGroup(sci), sci).toBeNull();
    }
  });
});

describe('fmtObsDate', () => {
  it('says today and yesterday, and gives the time when there is one', () => {
    expect(fmtObsDate('2026-12-15 07:30', '2026-12-15')).toBe('Today, 7:30 AM');
    expect(fmtObsDate('2026-12-14', '2026-12-15')).toBe('Yesterday');
    expect(fmtObsDate('2026-12-01 16:05', '2026-12-15')).toBe('Dec 1, 4:05 PM');
    expect(fmtObsDate('2026-12-02 12:00', '2026-12-15')).toBe('Dec 2, 12:00 PM');
    expect(fmtObsDate('2026-12-02 00:10', '2026-12-15')).toBe('Dec 2, 12:10 AM');
  });

  it('handles the turn of the year', () => {
    expect(fmtObsDate('2025-12-31 18:00', '2026-01-01')).toBe('Yesterday, 6:00 PM');
    expect(fmtObsDate('2025-12-20', '2026-01-02')).toBe('Dec 20, 2025');
    expect(fmtObsDate('garbled', '2026-01-02')).toBe('garbled');
  });
});

describe('ebirdRadiusKm and isEbirdKey', () => {
  it('sizes the search to the land, within eBird’s limits', () => {
    expect(ebirdRadiusKm([-97.01, 30.0, -97.0, 30.01])).toBe(25);
    expect(ebirdRadiusKm([-95.6, 30.3, -95.0, 30.9])).toBe(50);
    const mid = ebirdRadiusKm([-97.3, 30.0, -97.0, 30.3]);
    expect(mid).toBeGreaterThan(25);
    expect(mid).toBeLessThan(50);
  });

  it('accepts only letters and digits', () => {
    expect(isEbirdKey('abc123def456')).toBe(true);
    expect(isEbirdKey('abc 123')).toBe(false);
    expect(isEbirdKey('abc\n123def')).toBe(false);
    expect(isEbirdKey('')).toBe(false);
  });
});

describe('fetchGameBirds', () => {
  afterEach(() => vi.unstubAllGlobals());

  const obs = (o: Record<string, unknown>) => ({
    speciesCode: 'x',
    comName: 'X',
    sciName: 'X x',
    locName: 'Somewhere',
    obsDt: '2026-12-10 08:00',
    lat: 29.5,
    lng: -94.5,
    subId: 'S123',
    ...o,
  });

  it('keeps game birds, flags whooping cranes and sends the key only in a header', async () => {
    const fetchMock = vi.fn(async (_url: URL, _init: RequestInit) =>
      Response.json([
        obs({ speciesCode: 'moudov', comName: 'Mourning Dove', sciName: 'Zenaida macroura', obsDt: '2026-12-12 07:00', howMany: 14 }),
        obs({ speciesCode: 'mallar3', comName: 'Mallard', sciName: 'Anas platyrhynchos', obsDt: '2026-12-09' }),
        obs({ speciesCode: 'norpin', comName: 'Northern Pintail', sciName: 'Anas acuta', obsDt: '2026-12-13 16:00', howMany: 40, locationPrivate: true }),
        obs({ speciesCode: 'incdov', comName: 'Inca Dove', sciName: 'Columbina inca' }),
        obs({ speciesCode: 'whocra', comName: 'Whooping Crane', sciName: 'Grus americana', obsDt: '2026-12-11' }),
        obs({ speciesCode: 'sancra', comName: 'Sandhill Crane', sciName: 'Antigone canadensis', subId: 'bogus' }),
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    const report = await fetchGameBirds([-94.5, 29.6], 'abc123def456', 45, 80);
    expect(report.birds.map((b) => b.code)).toEqual(['norpin', 'mallar3', 'moudov', 'sancra']);
    expect(report.birds[0]).toMatchObject({ group: 'waterfowl', count: 40, privatePlace: true, checklist: 'S123' });
    expect(report.birds[1].count).toBeUndefined();
    expect(report.birds[3].checklist).toBeUndefined();
    expect(report.whoopingCrane?.date).toBe('2026-12-11');
    expect(report.whoopingCrane?.miles).toBeGreaterThan(6);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url.origin).toBe('https://api.ebird.org');
    expect(url.searchParams.get('dist')).toBe('50');
    expect(url.searchParams.get('back')).toBe('30');
    expect(url.searchParams.toString()).not.toContain('abc123def456');
    expect((init.headers as Record<string, string>)['X-eBirdApiToken']).toBe('abc123def456');
  });

  it('reports a rejected key separately from other errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })));
    await expect(fetchGameBirds([-97, 30], 'abc123def456', 7, 25)).rejects.toBeInstanceOf(EbirdKeyError);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    await expect(fetchGameBirds([-97, 30], 'abc123def456', 7, 25)).rejects.toThrow('HTTP 503');
  });
});
