import 'dotenv/config';
import { createPrismaClient, initializeDatabase } from '../db.js';
import { menus as allMenus, videoListings } from './snapshot.js';
import { demoId } from './seed.js';
import { randomEligibility } from '../modules/catalog/randomEligibility.js';

const videoOnly = process.argv.includes('--video');
const menus = allMenus.filter(m => videoListings.has(m.listingId) === videoOnly);
const prisma = createPrismaClient();
try {
  await initializeDatabase(prisma);
  await prisma.$transaction(async tx => {
    for (const menu of menus) {
      const { id: shopId, listingId: shopListingId, name, category, imageUrl, distanceMeters,
        etaMinutes, deliveryFeeCents, ratingTenths, salesCount, dishes } = menu;
      const shop = { name, category, imageUrl, distanceMeters };
      await tx.shop.upsert({ where: { id: shopId }, create: { id: shopId, ...shop }, update: shop });
      const listing = { etaMinutes, deliveryFeeCents, ratingTenths, salesCount, availability: 'AVAILABLE' };
      await tx.shopListing.upsert({ where: { id: shopListingId }, update: listing,
        create: { id: shopListingId, shopId, platformCode: 'MEITUAN', ...listing } });
      for (const dish of dishes) {
        const dishId = dish.id;
        const details = { name: dish.name, category: dish.category, imageUrl: dish.imageUrl, portion: 'REGULAR',
          randomEligible: randomEligibility(dish.name, dish.priceCents) };
        await tx.dish.upsert({ where: { id: dishId }, create: { id: dishId, shopId, ...details }, update: details });
        const id = demoId('dish-listing:meituan:' + dishId);
        // 仅估算菜单标价和每单配送费，未采集打包费及优惠券。
        const offer = { availability: dish.note ? 'UNAVAILABLE' : 'AVAILABLE', priceCents: dish.priceCents,
          salesCount: dish.salesCount, packagingFeeCents: 0, discountCents: 0 };
        await tx.dishListing.upsert({ where: { id }, update: offer,
          create: { id, shopId, shopListingId, dishId, ...offer } });
      }
    }
  }, { timeout: 30000 });
  console.log('Imported', menus.length, 'stores,', menus.flatMap(m => m.dishes).length, 'items');
} finally {
  await prisma.$disconnect();
}
