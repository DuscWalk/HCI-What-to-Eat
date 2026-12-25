import 'dotenv/config';
import { createPrismaClient, initializeDatabase } from '../db.js';
import { demoId } from './seed.js';
import { superModel as shop } from './supermodel.js';
import { randomEligibility } from '../modules/catalog/randomEligibility.js';

const prisma = createPrismaClient();
const shopId = demoId(`shop:${shop.id}`);
const shopListingId = demoId(`shop-listing:${shop.id}:MEITUAN`);
try {
  await initializeDatabase(prisma);
  await prisma.$transaction(async tx => {
    const data = { name: shop.name, imageUrl: shop.image, category: shop.category, distanceMeters: shop.distance };
    await tx.shop.upsert({ where: { id: shopId }, create: { id: shopId, ...data }, update: data });
    const platform = { availability: 'AVAILABLE', etaMinutes: shop.eta, deliveryFeeCents: 0,
      ratingTenths: Math.round(shop.rating * 10), salesCount: shop.sales, negativeReviewRatePermille: null };
    await tx.shopListing.upsert({ where: { id: shopListingId },
      create: { id: shopListingId, shopId, platformCode: 'MEITUAN', ...platform }, update: platform });
    for (const dish of shop.dishes) {
      const dishId = demoId(`dish:${dish.id}`);
      const details = { name: dish.name, imageUrl: dish.image, category: dish.category, portion: 'REGULAR',
        randomEligible: randomEligibility(dish.name, Math.round(dish.price * 100)) };
      await tx.dish.upsert({ where: { id: dishId }, create: { id: dishId, shopId, ...details }, update: details });
      const id = demoId(`dish-listing:${dish.id}:MEITUAN`);
      // 2026-12-19 菜单快照，仅估算标价，未计额外打包费和优惠。
      const price = { availability: 'AVAILABLE', priceCents: Math.round(dish.price * 100),
        packagingFeeCents: 0, discountCents: 0, salesCount: dish.sales };
      await tx.dishListing.upsert({ where: { id }, create: { id, shopId, dishId, shopListingId, ...price }, update: price });
    }
  }, { timeout: 30000 });
  console.log(shop.name, shopListingId, shop.dishes.length);
} finally {
  await prisma.$disconnect();
}
