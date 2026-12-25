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
