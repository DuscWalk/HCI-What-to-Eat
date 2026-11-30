import type { PreviewDish, PreviewShop } from './catalog';

export type PreviewConditions = { budget: number; eta: number; taste: string };
export type RankedPreviewDish = { shop: PreviewShop; dish: PreviewDish; qualityScore: number | null };
export const RECOMMENDATION_BATCH_SIZE = 3;

/** Isolated preview ranking. Production ranking still belongs to the backend. */
export function rankPreviewDishes(catalog: readonly PreviewShop[], conditions: PreviewConditions): RankedPreviewDish[] {
  const matches = catalog.flatMap((shop) => shop.dishes
    .filter((dish) => (!conditions.budget || dish.price <= conditions.budget)
      && (!conditions.eta || shop.eta <= conditions.eta)
      && (conditions.taste === '不限' || dish.taste === conditions.taste))
    .map((dish) => ({ shop, dish })));
  const maxSales = matches.reduce((max, { shop }) => shop.negativeReviewRatePermille === null
    ? max : Math.max(max, shop.sales), 0);
  return matches.map(({ shop, dish }) => ({ shop, dish,
    // Same normalization and equal weights as the agreed quality formula.
    qualityScore: shop.negativeReviewRatePermille === null ? null
      : ((maxSales === 0 ? 0 : shop.sales / maxSales)
        + shop.rating / 5 + (1 - shop.negativeReviewRatePermille / 1000)) / 3,
  })).sort((a, b) => (b.qualityScore ?? -1) - (a.qualityScore ?? -1)
    || compareId(a.shop.id, b.shop.id) || compareId(a.dish.id, b.dish.id));
}

function compareId(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }
