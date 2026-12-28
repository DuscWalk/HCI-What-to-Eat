import { PHONE_DEMO_FRAME } from '../PhoneDemo';

// 使用平台门店 ID，避免同名分店或其他平台误跳转。
const links = new Map([
  ['44999d17-716d-4191-868d-bcb3c2b7a45b', 'https://dpurl.cn/hXHjBhrz'],
  // These IDs come from the local Meituan catalog. Keying by listing ID keeps
  // same-brand branches separate even when their display names vary in punctuation.
  ['a3a796c8-56d6-5f87-86d5-1bfc31605948', 'http://dpurl.cn/OFLzydLz'], // Super Model超模厨房（南京新街口店）
  ['25e3c5fa-987e-5f16-95db-3e634a483215', 'http://dpurl.cn/b47vvSpz'], // 米村拌饭(金鹰珠江路店)
  ['6fa84dd7-5390-5065-a462-487b762534d6', 'http://dpurl.cn/MIsRhh7z'], // 瑞幸咖啡(鼓楼大润发店)
  ['63c34c4e-f457-582a-8e25-90dd9b90c356', 'http://dpurl.cn/k8JjakDz'], // 喜茶(南京金鹰珠江路店)
  ['43d050d6-6fc7-5559-a1d5-546413e8e120', 'http://dpurl.cn/ANWMLMpz'], // 老乡鸡（南京珠江路金鹰国际店）
  ['33d73d6a-dbd8-570f-a8c1-a8c3b9369775', 'http://dpurl.cn/ywAO9dFz'], // 塔斯汀中国汉堡（云南北路店）
  ['b05f4ab0-1ef6-5008-be64-3485e23e0dca', 'http://dpurl.cn/uQVHWEwz'], // 杨国福麻辣烫·麻辣拌(丹凤街店)
  ['2fe9267e-29a8-5eed-95fa-eff2f2658dff', 'http://dpurl.cn/3esw4zbz'], // 蜜雪冰城·现磨咖啡(南京大学广州路店)
  ['10e21e6f-2e5b-51d5-bef7-a6b11b1c8c46', 'http://dpurl.cn/79MP9s0z'], // 兰州牛肉面(珠江路中山大厦店)
  ['aa5feccb-c723-5d4a-8c53-cdfcc889b90a', 'http://dpurl.cn/RijtbdYz'], // 达美乐披萨（珠江路店）
  ['236bdb3a-203d-4c62-901b-6ca53d21b66e', 'http://dpurl.cn/hcfDPsSz'], // 必胜客（环亚凯瑟琳店）
  ['7777c765-f456-5159-9af4-b19a76de5328', 'http://dpurl.cn/RSpLdnwz'], // 南京大牌档（1912总统府店）
  ['0e93d806-3f6b-5520-b420-a33de1cf7d89', 'http://dpurl.cn/goF1yoFz'], // 大米先生新鲜现炒(儿童医院店)
  ['162b0dbe-7110-5643-9e7c-38ca6162a0d0', 'http://dpurl.cn/Tayg6h6z'], // 膳当家黄焖鸡(汉口店)
  ['d371556c-ba72-50f1-81bc-7f8d45422fda', 'http://dpurl.cn/GifQQM8z'], // 沙拉拉轻食(中式拌饭·张府园店)
  ['1972aab0-3f23-5551-8626-2efa813d6353', 'http://dpurl.cn/jcMvTtJz'], // 沙县小吃(中山路店)
  ['756acdba-339b-51c7-8c28-a0f84a97802f', 'http://dpurl.cn/9kljmkFz'], // 乡村基·川菜小炒（南京新街口店）
  ['0b66d5a2-2d4d-5bc6-85a6-1a3a863c1a93', 'http://dpurl.cn/nqzdB4nz'], // 赛百味·三明治(江苏电视台店)
  ['2bf40359-1fb4-5198-8877-f5b34a044337', 'http://dpurl.cn/qlblo3oz'], // 麦当劳＆麦咖啡（南京广州路店）
  ['3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'http://dpurl.cn/HRa3mKFz'], // 肯德基宅急送（广州路店），分享页标注广州路104号
  ['794699c7-142c-580e-84db-00ad6aaace4e', 'http://dpurl.cn/A0mzycBz'], // 袁记云饺(上海路店)
  ['b2c4edc8-37dc-5e2a-b05d-44f6cafada4f', 'http://dpurl.cn/K22DB9Oz'], // 拌将麻辣拌·麻辣烫(新街口店)
]);

export function storefrontUrl(listing: { id: string; platformCode: string }) {
  return listing.platformCode === 'MEITUAN' ? links.get(listing.id) : undefined;
}

export function selectionUrl(listing: { id: string; platformCode: string }) {
  return listing.platformCode === 'ELEME' ? 'https://h5.ele.me/' : storefrontUrl(listing);
}

export function navigateToStorefront(url: string) {
  // 在当前标签页前往门店，保留候选页供浏览器后退。
  const storefrontWindow = window.name === PHONE_DEMO_FRAME ? window.top ?? window : window;
  storefrontWindow.location.assign(url);
}
