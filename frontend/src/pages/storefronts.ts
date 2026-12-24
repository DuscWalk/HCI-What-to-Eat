// 使用平台门店 ID，避免同名分店或其他平台误跳转。
const links = new Map([
  ['44999d17-716d-4191-868d-bcb3c2b7a45b', 'https://dpurl.cn/hXHjBhrz'],
]);

export function storefrontUrl(listing: { id: string; platformCode: string }) {
  return listing.platformCode === 'MEITUAN' ? links.get(listing.id) : undefined;
}
