import { videoSnapshots } from './video-stores.js';
import { snapshots } from './five-stores.js';
import { demoId } from './seed.js';

export const menus = [...snapshots, ...videoSnapshots].map(({ key, dishes, ...store }) => ({
  ...store,
  id: demoId('shop:meituan:' + key),
  listingId: demoId('shop-listing:meituan:' + key),
  dishes: dishes.map(dish => ({
    ...dish,
    id: demoId(`dish:meituan:${key}:${dish.name}`),
  })),
}));
export const videoListings = new Map(videoSnapshots.map(s => [
  demoId('shop-listing:meituan:' + s.key), { videoSample: true, branchUnverified: s.unverified },
] as const));
export const priceLabels = new Map(videoSnapshots.flatMap(s => s.dishes.map(d => [
  demoId(`dish:meituan:${s.key}:${d.name}`), d.priceLabel,
] as const)));
export const snapshotListings = new Set(menus.map(m => m.listingId));
export const snapshotNotes = new Map(menus.flatMap(m => m.dishes.map(d => [d.id, d.note] as const)));

// The snapshot gives lower bounds. Keep the numeric counts for sorting.
export const salesLowerBounds = new Set([
  '86566df1-889f-49a9-8ed5-ee2915fe8cfe', // 招牌汉堡4件套 200+
  '53978f6b-5204-460c-8208-c10a845a1ae9', // 椰椰奶香玉米条 100+
  '1323bb3a-061a-4f94-a56c-6102c782f623', // 香草凤尾虾 200+
]);
