import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { demoShops } from './catalog.js';
import { randomEligibility } from '../modules/catalog/randomEligibility.js';

export function demoId(key: string): string {
  const hex = createHash('sha256').update(`wte-local-demo-v1:${key}`).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

/** Idempotent upserts for demo IDs only; users, sessions, settings and other rows are untouched. */
export async function seedDemo(prisma: PrismaClient) {
  await prisma.$transaction(async (tx) => {
    for (const shop of demoShops) {
      const shopId = demoId(`shop:${shop.id}`);
      const shopData = { name: shop.name, imageUrl: shop.image, category: shop.category, distanceMeters: shop.distance };
      await tx.shop.upsert({ where: { id: shopId }, create: { id: shopId, ...shopData }, update: shopData });
      for (const [index, platformCode] of ['MEITUAN', 'ELEME'].entries()) {
        const id = demoId(`shop-listing:${shop.id}:${platformCode}`);
        const data = { availability: 'AVAILABLE', etaMinutes: shop.eta + index * 3,
          deliveryFeeCents: (shop.category === '奶茶咖啡' ? 100 : 200) + index * 50,
          ratingTenths: Math.round(shop.rating * 10), salesCount: Math.round(shop.sales * (1 - index * .2)),
          negativeReviewRatePermille: shop.negativeReviewRatePermille === null ? null : shop.negativeReviewRatePermille + index * 5 };
        await tx.shopListing.upsert({ where: { id }, create: { id, shopId, platformCode, ...data }, update: data });
      }
      for (const dish of shop.dishes) {
        const dishId = demoId(`dish:${dish.id}`);
        const data = { name: dish.name, imageUrl: dish.image, category: dish.category ?? shop.category,
          tasteTagsJson: JSON.stringify(dish.tasteTags), allergenTagsJson: JSON.stringify(dish.allergenTags),
          portion: 'REGULAR', randomEligible: randomEligibility(dish.name, Math.round(dish.price * 100)) };
        await tx.dish.upsert({ where: { id: dishId }, create: { id: dishId, shopId, ...data }, update: data });
        for (const [index, platformCode] of ['MEITUAN', 'ELEME'].entries()) {
          const id = demoId(`dish-listing:${dish.id}:${platformCode}`);
          const listing = { availability: 'AVAILABLE', priceCents: Math.round(dish.price * 100) + index * 50,
            packagingFeeCents: shop.category === '奶茶咖啡' ? 50 : 100,
            discountCents: 0, salesCount: Math.round(dish.sales * (1 - index * .2)) };
          await tx.dishListing.upsert({ where: { id }, create: { id, dishId, shopId,
            shopListingId: demoId(`shop-listing:${shop.id}:${platformCode}`), ...listing }, update: listing });
        }
      }
    }
  }, { timeout: 30_000 });
  const dishes = demoShops.reduce((sum, shop) => sum + shop.dishes.length, 0);
  return { shops: demoShops.length, dishes, shopListings: demoShops.length * 2, dishListings: dishes * 2 };
}
