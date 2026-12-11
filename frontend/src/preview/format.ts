export const money = (price: number | null) => price === null ? '待确认' : price.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
export const distanceLabel = (distance: number | null) => distance === null ? '距离未知' : distance < 1000 ? `${distance}m` : `${(distance / 1000).toFixed(1)}km`;
