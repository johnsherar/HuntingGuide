/**
 * Food crops for game birds around a land, from the USDA Cropland Data Layer
 * figures in crops.json.
 */
import type { CropArea } from '../types.ts';

export type FoodGroup = 'dove' | 'waterfowl';

export const FOOD_GROUP_LABELS: Record<FoodGroup, string> = {
  dove: 'Dove foods',
  waterfowl: 'Waterfowl & crane foods',
};

/** Grain and seed crops that draw doves, or ducks, geese and sandhill cranes, matched on the crop name. */
const FOODS: { food: string; re: RegExp; groups: FoodGroup[] }[] = [
  { food: 'sorghum', re: /sorghum/i, groups: ['dove', 'waterfowl'] },
  { food: 'corn', re: /corn/i, groups: ['dove', 'waterfowl'] },
  { food: 'wheat', re: /wheat/i, groups: ['dove', 'waterfowl'] },
  { food: 'rice', re: /\brice\b/i, groups: ['waterfowl'] },
  { food: 'soybeans', re: /soybean/i, groups: ['waterfowl'] },
  { food: 'peanuts', re: /peanut/i, groups: ['dove', 'waterfowl'] },
  { food: 'sunflower', re: /sunflower/i, groups: ['dove'] },
  { food: 'millet', re: /millet/i, groups: ['dove', 'waterfowl'] },
  { food: 'oats', re: /\boats\b/i, groups: ['dove', 'waterfowl'] },
  { food: 'barley', re: /barley/i, groups: ['dove', 'waterfowl'] },
  { food: 'rye', re: /\brye\b/i, groups: ['dove'] },
  { food: 'triticale', re: /triticale/i, groups: ['dove'] },
  { food: 'safflower', re: /safflower/i, groups: ['dove'] },
  { food: 'canola', re: /canola/i, groups: ['dove'] },
];

/** The food crops in one CDL class: "Double crop: winter wheat/sorghum" → wheat and sorghum. */
export function foodsIn(crop: string): { food: string; groups: FoodGroup[] }[] {
  return FOODS.filter((f) => f.re.test(crop)).map(({ food, groups }) => ({ food, groups }));
}

/** Which groups a crop feeds. */
export function feeds(crop: string): FoodGroup[] {
  return [...new Set(foodsIn(crop).flatMap((f) => f.groups))];
}

export interface FoodSummary {
  group: FoodGroup;
  /** Acres of fields with at least one of the group's foods (a double-cropped field counts once). */
  acres: number;
  /** Acres by food, largest first; a double-cropped field counts for both of its crops. */
  foods: [string, number][];
}

export function foodSummary(area: CropArea, group: FoodGroup): FoodSummary {
  let acres = 0;
  const byFood = new Map<string, number>();
  for (const [crop, a] of area.top) {
    const foods = foodsIn(crop).filter((f) => f.groups.includes(group));
    if (!foods.length) continue;
    acres += a;
    for (const f of foods) byFood.set(f.food, (byFood.get(f.food) ?? 0) + a);
  }
  return { group, acres, foods: [...byFood.entries()].sort((x, y) => y[1] - x[1]) };
}
