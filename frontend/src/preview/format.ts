export const money = (price: number | null) => price === null ? '金额未知' : price.toFixed(2);
export const distanceLabel = (distance: number | null) => distance === null ? '距离未知' : distance < 1000 ? `${distance}m` : `${(distance / 1000).toFixed(1)}km`;
