import type { PreviewDish, PreviewShop } from './catalog';
import type { LiveConditions } from '../api/discovery';

export type RankedPreviewDish = { shop: PreviewShop; dish: PreviewDish; qualityScore: number | null; matchedTasteTags?: string[] };
export const RECOMMENDATION_BATCH_SIZE = 3;

/** Preview dishes carry one tag, so one is the best possible nonzero match. */
export function rankPreviewDishes(catalog: readonly PreviewShop[], conditions: LiveConditions): RankedPreviewDish[] {
  const matches = catalog.flatMap((shop) => shop.dishes
    .filter((dish) => (!conditions.budget || dish.price <= conditions.budget)
      && (!conditions.eta || shop.eta <= conditions.eta)
      && (!conditions.tasteTags.length || conditions.tasteTags.includes(dish.taste)))
    .map((dish) => ({ shop, dish })));
  const maxSales = matches.reduce((max, { shop }) => shop.negativeReviewRatePermille === null
    ? max : Math.max(max, shop.sales), 0);
  return matches.map(({ shop, dish }) => ({ shop, dish,
    ...(conditions.tasteTags.length > 1 ? { matchedTasteTags: [dish.taste] } : {}),
    // Same normalization and equal weights as the agreed quality formula.
    qualityScore: shop.negativeReviewRatePermille === null ? null
      : ((maxSales === 0 ? 0 : shop.sales / maxSales)
        + shop.rating / 5 + (1 - shop.negativeReviewRatePermille / 1000)) / 3,
  })).sort((a, b) => (b.qualityScore ?? -1) - (a.qualityScore ?? -1)
    || compareId(a.shop.id, b.shop.id) || compareId(a.dish.id, b.dish.id));
}

function compareId(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }
