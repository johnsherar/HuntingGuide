import { describe, expect, it } from 'vitest';
import { toConusAlbers } from '../../scripts/build-data/geo.ts';
import { albersBox, cropName, isCropClass, parseCdlJson } from '../../scripts/build-data/sources/crops.ts';

describe('CONUS Albers (EPSG:5070)', () => {
  it('matches PROJ to the centimeter', () => {
    // Reference values from proj4 with +proj=aea +lat_0=23 +lon_0=-96 +lat_1=29.5 +lat_2=45.5 +ellps=GRS80.
    const cases: [[number, number], [number, number]][] = [
      [[-96, 23], [0, 0]],
      [[-97.7431, 30.2672], [-167451.37, 800570.85]],
      [[-102.3, 33.6], [-580208.82, 1189523.68]],
      [[-94.0, 29.7], [193451.63, 738130.28]],
      [[-106.5, 31.8], [-987894.58, 1024132.6]],
    ];
    for (const [lonLat, [x, y]] of cases) {
      const [px, py] = toConusAlbers(lonLat);
      expect(Math.abs(px - x)).toBeLessThan(0.05);
      expect(Math.abs(py - y)).toBeLessThan(0.05);
    }
  });
});

describe('albersBox', () => {
  it('grows the box by the buffer on every side', () => {
    const bbox: [number, number, number, number] = [-97.8, 30.2, -97.7, 30.3];
    const [x0, y0, x1, y1] = albersBox(bbox, 2);
    for (const corner of [
      [bbox[0], bbox[1]],
      [bbox[2], bbox[3]],
    ] as [number, number][]) {
      const [x, y] = toConusAlbers(corner);
      expect(x).toBeGreaterThan(x0 + 3000);
      expect(x).toBeLessThan(x1 - 3000);
      expect(y).toBeGreaterThan(y0 + 3000);
      expect(y).toBeLessThan(y1 - 3000);
    }
    // 0.1° of latitude is about 11.1 km, plus 2 miles (3.2 km) on each side.
    expect(y1 - y0).toBeGreaterThan(17_000);
    expect(y1 - y0).toBeLessThan(18_000);
    expect(Number.isInteger(x0)).toBe(true);
  });
});

describe('crop classes and names', () => {
  it('keeps cropland and leaves out pasture, forest, water and fallow', () => {
    for (const v of [1, 4, 5, 24, 26, 36, 37, 74, 205, 225, 236, 254]) expect(isCropClass(v)).toBe(true);
    for (const v of [61, 63, 64, 81, 82, 83, 87, 111, 121, 141, 152, 176, 190, 195]) expect(isCropClass(v)).toBe(false);
  });

  it('spells out double crops and terse names', () => {
    expect(cropName('Dbl Crop WinWht/Sorghum')).toBe('Double crop: winter wheat/sorghum');
    expect(cropName('Dbl Crop Durum Wht/Sorghum')).toBe('Double crop: durum wheat/sorghum');
    expect(cropName('Dbl Crop Soybeans/Oats')).toBe('Double crop: soybeans/oats');
    expect(cropName('Misc Vegs & Fruits')).toBe('Vegetables & fruits');
    expect(cropName('Other Hay/Non Alfalfa')).toBe('Hay (not alfalfa)');
    expect(cropName(' Sorghum ')).toBe('Sorghum');
  });
});

describe('parseCdlJson', () => {
  it('reads the service’s bare-key JSON', () => {
    const text =
      '{success:true, totalCount:3, fileName:"D:/CDL/NASS_DATA_CACHE/CDL_2025_clip.tif", rows:[' +
      '{value:1, count:2, category:"Corn", color:"#FFD400", acreage:0.4},' +
      '{value:24, count:36309, category:"Winter Wheat", color:"#A87000", acreage:8074.9},' +
      '{value:176, count:900, category:"Grass/Pasture", color:"#E8FFBF", acreage:200.1}]}';
    expect(parseCdlJson(text)).toEqual([
      { value: 1, category: 'Corn', acreage: 0.4 },
      { value: 24, category: 'Winter Wheat', acreage: 8074.9 },
      { value: 176, category: 'Grass/Pasture', acreage: 200.1 },
    ]);
  });

  it('throws when the service reports a failure', () => {
    expect(() => parseCdlJson('{success:false, rows:[]}')).toThrow();
    expect(() => parseCdlJson('not json')).toThrow();
  });
});
