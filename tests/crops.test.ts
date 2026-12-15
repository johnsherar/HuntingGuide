import { describe, expect, it } from 'vitest';
import { feeds, foodsIn, foodSummary } from '../src/lib/crops.ts';
import type { CropArea } from '../src/types.ts';

describe('food crops', () => {
  it('finds each food in a crop name', () => {
    expect(foodsIn('Double crop: winter wheat/sorghum').map((f) => f.food)).toEqual(['sorghum', 'wheat']);
    expect(feeds('Rice')).toEqual(['waterfowl']);
    expect(feeds('Sunflower')).toEqual(['dove']);
    expect(feeds('Sorghum').sort()).toEqual(['dove', 'waterfowl']);
    expect(feeds('Rye')).toEqual(['dove']);
    expect(feeds('Cotton')).toEqual([]);
    expect(feeds('Hay (not alfalfa)')).toEqual([]);
  });

  it('totals acres once per field, and per food for double crops', () => {
    const area: CropArea = {
      boxAcres: 20000,
      cropAcres: 6650,
      top: [
        ['Cotton', 5000],
        ['Sorghum', 1200],
        ['Double crop: winter wheat/sorghum', 300],
        ['Sunflower', 100],
        ['Rice', 50],
      ],
    };
    expect(foodSummary(area, 'dove')).toEqual({
      group: 'dove',
      acres: 1600,
      foods: [
        ['sorghum', 1500],
        ['wheat', 300],
        ['sunflower', 100],
      ],
    });
    const ducks = foodSummary(area, 'waterfowl');
    expect(ducks.acres).toBe(1550);
    expect(ducks.foods.map(([f]) => f)).toEqual(['sorghum', 'wheat', 'rice']);
  });

  it('reports nothing for land with no grain', () => {
    expect(foodSummary({ boxAcres: 100, cropAcres: 0, top: [] }, 'dove')).toEqual({ group: 'dove', acres: 0, foods: [] });
  });
});
