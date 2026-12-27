import '../test/pointerEvent';
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CandidatesPage } from './CandidatesPage';
import { forgetPickedRecord } from '../candidatePick';
import { navigateToStorefront, storefrontUrl } from './storefronts';
import { fastestShopIds, platformSavings, type ShopCard, type ShopOffer } from './groupPlan';
import { defaultSettings } from '../test/settingsFixture';

vi.mock('./storefronts', async importOriginal => ({
  ...await importOriginal<typeof import('./storefronts')>(), navigateToStorefront: vi.fn(),
}));

afterEach(() => {
  vi.mocked(navigateToStorefront).mockClear();
  window.history.replaceState(null, '', '/');
  document.documentElement.scrollTop = 0;
  localStorage.clear();
  vi.useRealTimers();
});

// 两家店：谷香小馆在美团、饿了么都有，面面俱到只在饿了么。
const offer = (id: string, listing: string, platformCode: 'MEITUAN' | 'ELEME', totalCents: number | null, deliveryCents = 300) =>
  ({ id, shopListingId: listing, platformCode, availability: 'AVAILABLE', priceStatus: totalCents === null ? 'INCOMPLETE' : 'COMPLETE', etaMinutes: 30,
    price: { totalCents, components: { deliveryCents: totalCents === null ? null : deliveryCents } } });
const guxiang = { id: 'shop-1', name: '谷香小馆', platformListings: [
  { id: 'shop-1-m', platformCode: 'MEITUAN' as const, availability: 'AVAILABLE', etaMinutes: 30 },
  { id: 'shop-1-e', platformCode: 'ELEME' as const, availability: 'AVAILABLE', etaMinutes: 25 },
] };
const mian = { id: 'shop-2', name: '面面俱到', platformListings: [{ id: 'shop-2-e', platformCode: 'ELEME' as const, availability: 'AVAILABLE', etaMinutes: 20 }] };
const rice = { id: 'dish-1', name: '鸡腿饭', imageUrl: null, shop: guxiang, lowestComparableOfferId: 'o1m',
  offers: [offer('o1m', 'shop-1-m', 'MEITUAN', 2300), offer('o1e', 'shop-1-e', 'ELEME', 2500)] };
const soup = { id: 'dish-2', name: '紫菜汤', imageUrl: null, shop: guxiang, lowestComparableOfferId: 'o2m',
  offers: [offer('o2m', 'shop-1-m', 'MEITUAN', 800), offer('o2e', 'shop-1-e', 'ELEME', 700)] };
const noodle = { id: 'dish-3', name: '牛肉面', imageUrl: null, shop: mian, lowestComparableOfferId: 'o3e', offers: [offer('o3e', 'shop-2-e', 'ELEME', 1800, 200)] };
const listingId = '33d73d6a-dbd8-570f-a8c1-a8c3b9369775';
const storeUrl = 'http://dpurl.cn/ywAO9dFz';
const burger = { ...rice, name: '中国汉堡', shop: { ...guxiang, name: '塔斯汀',
  platformListings: [{ ...guxiang.platformListings[0]!, id: listingId }] }, offers: [offer('o1m', listingId, 'MEITUAN', 1800)] };

type Group = { id: string; name: string; position: number; shops: { shopId: string; shopListingId: string }[] };
function server(options: { groups?: Group[]; items?: { groupId: string; dish: typeof rice; quantity?: number }[]; fail?: (method: string, url: string) => Response | Promise<Response> | undefined } = {}) {
  const groups: Group[] = options.groups ?? [{ id: 'g1', name: '分组1', position: 0, shops: [] }];
  let items = (options.items ?? []).map(item => ({ groupId: item.groupId, dishId: item.dish.id, dish: item.dish, quantity: item.quantity ?? 1, status: 'ACTIVE', chosenListingId: null, chosenListingState: 'NONE', canRestore: false }));
  const calls: { method: string; url: string; body?: unknown }[] = [];
  // 移走的菜和原来的位置，恢复时放回去。
  let removed: { row: (typeof items)[number]; index: number }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input, init) => {
    const url = String(input), method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const failure = options.fail?.(method, url);
    if (failure) return failure;
    const group = new URL(url, 'http://x').searchParams.get('groupId');
    if (url.includes('/me/settings')) return Response.json({ data: defaultSettings });
    if (url.endsWith('/candidate-groups') && method === 'GET') return Response.json({ data: { items: groups, limit: 10 } });
    if (url.endsWith('/candidate-groups') && method === 'POST') { const created = { id: `g${groups.length + 1}`, name: `分组${groups.length + 1}`, position: groups.length, shops: [] }; groups.push(created); return Response.json({ data: created }, { status: 201 }); }
    if (url.endsWith('/candidate-groups/order') && method === 'PUT') {
      const ordered = body.groupIds.map((id: string, position: number) => ({ ...groups.find(g => g.id === id)!, position }));
      groups.splice(0, groups.length, ...ordered);
      return Response.json({ data: { items: groups } });
    }
    const groupMatch = url.match(/candidate-groups\/([^/?]+)$/);
    if (groupMatch && method === 'PATCH') { const target = groups.find(g => g.id === groupMatch[1])!; target.name = body.name; return Response.json({ data: target }); }
    if (groupMatch && method === 'DELETE') { groups.splice(groups.findIndex(g => g.id === groupMatch[1]), 1); items = items.filter(i => i.groupId !== groupMatch[1]); if (!groups.length) groups.push({ id: 'g9', name: '分组1', position: 0, shops: [] }); return new Response(null, { status: 204 }); }
    if (url.endsWith('/selections') && method === 'POST') return Response.json({ data: { ...body, id: `record-${body.requestId}` } }, { status: 201 });
    if (url.includes('/records/') && method === 'DELETE') return new Response(null, { status: 204 });
    const restoreMatch = url.match(/candidates\/([^/?]+)\/restore/);
    if (restoreMatch && method === 'POST') {
      const back = removed.find(r => r.row.groupId === group && r.row.dishId === restoreMatch[1]);
      if (!back) return Response.json({ error: { code: 'CANDIDATE_STATE_CONFLICT', message: 'conflict' } }, { status: 409 });
      removed = removed.filter(r => r !== back); items.splice(back.index, 0, back.row);
      return Response.json({ data: back.row });
    }
    const dishMatch = url.match(/candidates\/([^/?]+)/);
    if (dishMatch && method === 'DELETE') {
      const index = items.findIndex(i => i.groupId === group && i.dishId === dishMatch[1]);
      if (index >= 0) { removed.push({ row: items[index]!, index }); items.splice(index, 1); }
      return new Response(null, { status: 204 });
    }
    if (dishMatch && method === 'PATCH') { const row = items.find(i => i.groupId === group && i.dishId === dishMatch[1])!; row.quantity = body.quantity; return Response.json({ data: row }); }
    if (url.includes('/candidates') && method === 'DELETE') { items = items.filter(i => i.groupId !== group); return new Response(null, { status: 204 }); }
    if (url.includes('/candidates')) return Response.json({ data: { items, total: items.length, page: 1, pageSize: 100, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
    throw new Error(`unexpected ${method} ${url}`);
  }));
  return { calls, groups };
}

const offerRow = (name: string) => screen.getByRole('group', { name });
const shopBadges = (name: string) => [...screen.getByRole('article', { name }).querySelectorAll('.b-shop-head .b-mark')].map(mark => mark.textContent);
const savingOf = (name: string) => offerRow(name).querySelector('.b-saving')?.textContent ?? null;
const shopNames = () => within(screen.getByRole('list', { name: '可选店铺' })).getAllByRole('article').map(card => card.getAttribute('aria-label'));
const offerNamesIn = (shop: string) => [...screen.getByRole('article', { name: shop }).querySelectorAll('.b-offer-row')].map(row => row.getAttribute('aria-label'));

it('compares a delivery-only listing using its fee at the threshold regardless of order size', async () => {
  const dish = { ...rice, shop: {
    id: 'c746cd24-d961-5560-be0f-b7d7ebbc9241', name: '老乡鸡', platformListings: [
      guxiang.platformListings[0]!,
      { ...guxiang.platformListings[1]!, availability: 'UNKNOWN', distanceMeters: 555,
        deliveryFeeCents: null, deliveryFeeMinimumCents: 2500, deliveryFeeAtMinimumCents: 20 },
    ],
  }, offers: [offer('o1m', 'shop-1-m', 'MEITUAN', 1760, 360)] };
  const { calls } = server({ items: [{ groupId: 'g1', dish }] });
  render(<CandidatesPage onHome={() => {}} />);

  const eleme = within(await screen.findByRole('group', { name: '老乡鸡（饿了么）' }));
  expect(eleme.getByText('¥14.20')).toBeVisible();
  expect(eleme.getByText('配送¥0.20')).toBeVisible();
  expect(eleme.queryByText(/满¥25/)).not.toBeInTheDocument();
  expect(savingOf('老乡鸡（饿了么）')).toBe('省¥3.40');
  expect(savingOf('老乡鸡（美团）')).toBeNull();

  const quantity = within(screen.getByRole('group', { name: '鸡腿饭的份数' }));
  fireEvent.click(quantity.getByRole('button', { name: /增加/ }));
  expect(await eleme.findByText('¥32.20')).toBeVisible();
  expect(eleme.getByText('配送¥0.20')).toBeVisible();
  expect(within(offerRow('老乡鸡（美团）')).getByText('¥31.60')).toBeVisible();
  expect(savingOf('老乡鸡（美团）')).toBe('省¥0.60');

  fireEvent.click(eleme.getByRole('button', { name: '选定' }));
  const link = await eleme.findByRole('link', { name: '前往店铺' });
  expect(link).toHaveAttribute('href', 'https://h5.ele.me/');
  expect(eleme.queryByText('已选定')).toBeNull();
  expect(eleme.getByRole('button', { name: '取消选定' })).toBeVisible();
  expect(calls.find(call => call.method === 'POST' && call.url.endsWith('/selections'))?.body)
    .toMatchObject({ shopId: dish.shop.id, shopListingId: 'shop-1-e', dishIds: ['dish-1'] });
  expect(navigateToStorefront).not.toHaveBeenCalled();
  fireEvent.click(link);
  await waitFor(() => expect(navigateToStorefront).toHaveBeenCalledWith('https://h5.ele.me/'));
  expect(navigateToStorefront).toHaveBeenCalledOnce();

  fireEvent.click(eleme.getByRole('button', { name: '取消选定' }));
  expect(await eleme.findByRole('button', { name: '选定' })).toBeEnabled();
});

it('resolves only the exact Meituan catalog listings for the supplied store links', () => {
  const links = [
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
    ['3e18d3d5-a80d-534d-9c0c-6b7baeec842c', 'http://dpurl.cn/HRa3mKFz'], // 肯德基宅急送（广州路店）
    ['794699c7-142c-580e-84db-00ad6aaace4e', 'http://dpurl.cn/A0mzycBz'], // 袁记云饺(上海路店)
    ['b2c4edc8-37dc-5e2a-b05d-44f6cafada4f', 'http://dpurl.cn/K22DB9Oz'], // 拌将麻辣拌·麻辣烫(新街口店)
  ] as const;
  for (const [id, url] of links) expect(storefrontUrl({ id, platformCode: 'MEITUAN' })).toBe(url);
  expect(storefrontUrl({ id: links[0][0]!, platformCode: 'ELEME' })).toBeUndefined();
  expect(storefrontUrl({ id: 'unknown-branch', platformCode: 'MEITUAN' })).toBeUndefined();
  // Similar brand name in a different branch must not inherit the listed link.
  expect(storefrontUrl({ id: 'unlisted-nanjing-dapaidang-branch', platformCode: 'MEITUAN' })).toBeUndefined();
});

it('groups dishes and platform quotes inside one card per shop, filters by platform and sorts by delivery time or price', async () => {
  server({ items: [{ groupId: 'g1', dish: rice, quantity: 2 }, { groupId: 'g1', dish: soup }, { groupId: 'g1', dish: noodle }] });
  render(<CandidatesPage onHome={() => {}} />);
  await screen.findByRole('list', { name: '可选店铺' });
  // 默认不限平台、按送达时间：面面俱到 20 分钟排前，谷香小馆（最快饿了么 25 分钟）排后。
  expect(shopNames()).toEqual(['面面俱到', '谷香小馆']);
  expect(offerNamesIn('谷香小馆')).toEqual(['谷香小馆（饿了么）', '谷香小馆（美团）']);
  // 菜品和份数就在对应店铺卡内，不再拆到下面。
  const guxiangCard = within(screen.getByRole('article', { name: '谷香小馆' }));
  expect(guxiangCard.getByRole('group', { name: '鸡腿饭的份数' })).toHaveTextContent('2');
  expect(guxiangCard.getByRole('heading', { name: '紫菜汤' })).toBeVisible();
  expect(guxiangCard.getByText('¥20.00起')).toBeVisible();
  expect(guxiangCard.getByText('共3份')).toBeVisible();
  // 谷香小馆：美团小计 4500（触发满35减10）+ 配送 300 - 1000 = 3800；饿了么小计 4800 + 300 - 1000 = 4100。配送费一家店只算一次。
  const meituan = within(offerRow('谷香小馆（美团）'));
  expect(meituan.getByText('¥38.00')).toBeVisible();
  expect(meituan.queryByText('满35减10')).not.toBeInTheDocument();
  expect(meituan.getByText('30分钟')).toBeVisible();
  expect(meituan.getByText('配送¥3.00')).toBeVisible();
  expect(within(offerRow('谷香小馆（饿了么）')).getByText('¥41.00')).toBeVisible();
  expect(within(offerRow('面面俱到（饿了么）')).getByText('¥18.00')).toBeVisible();
  // “最快”跨店标在店头，“省¥X.XX”同店跨平台标在平台行。
  expect(shopBadges('面面俱到')).toEqual(['最快']);
  expect(shopBadges('谷香小馆')).toEqual([]);
  expect(savingOf('谷香小馆（美团）')).toBe('省¥3.00');
  expect(savingOf('谷香小馆（饿了么）')).toBeNull();
  expect(savingOf('面面俱到（饿了么）')).toBeNull();

  fireEvent.click(within(screen.getByRole('group', { name: '排序' })).getByRole('button', { name: '价格' }));
  expect(shopNames()).toEqual(['面面俱到', '谷香小馆']);
  expect(offerNamesIn('谷香小馆')).toEqual(['谷香小馆（美团）', '谷香小馆（饿了么）']);
  fireEvent.click(within(screen.getByRole('group', { name: '平台' })).getByRole('button', { name: '美团' }));
  expect(shopNames()).toEqual(['谷香小馆']);
  expect(offerNamesIn('谷香小馆')).toEqual(['谷香小馆（美团）']);
  expect(shopBadges('谷香小馆')).toEqual([]);
  expect(savingOf('谷香小馆（美团）')).toBeNull();
  fireEvent.click(within(screen.getByRole('group', { name: '平台' })).getByRole('button', { name: '饿了么' }));
  expect(shopNames()).toEqual(['面面俱到', '谷香小馆']);
  expect(shopBadges('面面俱到')).toEqual(['最快']);
  expect(offerNamesIn('谷香小馆')).toEqual(['谷香小馆（饿了么）']);
  expect(savingOf('谷香小馆（饿了么）')).toBeNull();
});

it('shows only per-shop savings without a fastest badge when there is a single shop', async () => {
  // 只有谷香小馆：美团 30 分钟 ¥23.00，饿了么 25 分钟 ¥25.00。
  server({ items: [{ groupId: 'g1', dish: rice }] });
  render(<CandidatesPage onHome={() => {}} />);
  await screen.findByRole('list', { name: '可选店铺' });
  expect(shopBadges('谷香小馆')).toEqual([]);
  expect(savingOf('谷香小馆（美团）')).toBe('省¥2.00');
  expect(savingOf('谷香小馆（饿了么）')).toBeNull();
});

it('marks tied fastest shops and exact platform savings, omitting badges when equal', () => {
  const base = { shop: guxiang, items: [], selectable: true } as unknown as ShopOffer;
  const makeOffer = (key: string, etaMinutes: number | null, totalCents: number | null, selectable = true) =>
    ({ ...base, key, etaMinutes, totalCents, dishSubtotalCents: totalCents, packagingCents: 0, deliveryCents: 0,
      discountCents: 0, coupon: null, selectable, listing: guxiang.platformListings[0] }) as ShopOffer;
  const makeCard = (id: string, offers: ShopOffer[]) => ({ shop: { ...guxiang, id }, items: [], offers, best: offers[0] ?? null }) as ShopCard;

  expect([...fastestShopIds([makeCard('a', [makeOffer('a1', 20, 1000)]), makeCard('b', [makeOffer('b1', 20, 1200)]), makeCard('c', [makeOffer('c1', 30, 1000)]), makeCard('d', [makeOffer('d1', 10, 100, false)])])]).toEqual(['a', 'b']);
  expect(fastestShopIds([makeCard('a', [makeOffer('a1', 20, 1000)]), makeCard('b', [makeOffer('b1', 20, 1200)])]).size).toBe(0);
  expect([...fastestShopIds([makeCard('a', [makeOffer('a1', null, null)]), makeCard('b', [makeOffer('b1', 20, 1000)])])]).toEqual(['b']);

  expect(Object.fromEntries(platformSavings([makeOffer('m', 30, 2000), makeOffer('e', 30, 2350)]))).toEqual({ m: 350 });
  expect(platformSavings([makeOffer('m', 30, 2000), makeOffer('e', 30, 2000)]).size).toBe(0);
  expect(platformSavings([makeOffer('m', 30, 2000), makeOffer('e', 30, 1500, false)]).size).toBe(0);
});

it('sums packaging fee per portion, shows breakdown, and applies the better of coupon or item discount without double counting', async () => {
  const boxed = {
    id: 'dish-pack', name: '盖浇饭', imageUrl: null, shop: mian, lowestComparableOfferId: 'op',
    offers: [{
      id: 'op', shopListingId: 'shop-2-e', platformCode: 'ELEME' as const, availability: 'AVAILABLE', priceStatus: 'COMPLETE', etaMinutes: 20,
      price: { totalCents: 1800, components: { dishCents: 1400, packagingCents: 200, deliveryCents: 200, discountCents: 300 } },
    }],
  };
  server({ items: [{ groupId: 'g1', dish: boxed, quantity: 2 }] });
  render(<CandidatesPage onHome={() => {}} />);
  const card = within(await screen.findByRole('article', { name: '面面俱到' }));
  // 单菜参考价只显示菜价本身（不含打包费和配送费）。
  expect(card.getByText('¥14.00')).toBeVisible();
  // 2 份：菜价 2800 + 打包 400 = 3200；单品折扣 600 > 通用神券满20减5（500），取 600 不叠加；3200 + 配送 200 - 600 = 2800。
  const row = within(offerRow('面面俱到（饿了么）'));
  expect(row.getByText('¥28.00')).toBeVisible();
  expect(row.queryByText(/满20减5|已减/)).not.toBeInTheDocument();
  expect(row.getByText('20分钟')).toBeVisible();
  expect(row.getByText('配送¥2.00 / 打包¥4.00')).toBeVisible();
  // 加到 3 份：菜价 4200 + 打包 600 = 4800；通用神券满35减10（1000）> 单品折扣 900，切换为满35减10；4800 + 200 - 1000 = 4000。
  fireEvent.click(card.getByRole('button', { name: '增加一份：盖浇饭' }));
  expect(row.getByText('¥40.00')).toBeVisible();
  expect(row.queryByText(/满35减10|已减/)).not.toBeInTheDocument();
  expect(row.getByText('配送¥2.00 / 打包¥6.00')).toBeVisible();
});

it('opens the shop only when its link is clicked after selection and reuses a failed request ID', async () => {
  const open = vi.fn();
  vi.stubGlobal('open', open);
  const id = '44999d17-716d-4191-868d-bcb3c2b7a45b';
  const dish = { ...rice, shop: { ...guxiang, name: '超模厨房',
    platformListings: [{ ...guxiang.platformListings[0]!, id }] }, offers: [offer('o1m', id, 'MEITUAN', 5000, 0)] };
  let failures = 1;
  const { calls } = server({ items: [{ groupId: 'g1', dish }], fail: (method, url) =>
    method === 'POST' && url.endsWith('/selections') && failures-- > 0
      ? Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 }) : undefined });
  render(<CandidatesPage onHome={() => {}} />);
  const row = within(await screen.findByRole('group', { name: '超模厨房（美团）' }));
  expect(row.getByText('¥50.00')).toBeVisible();
  fireEvent.click(row.getByRole('button', { name: '选定' }));
  await screen.findByText('服务正忙，请稍后重试。');
  expect(navigateToStorefront).not.toHaveBeenCalled();
  expect(row.queryByRole('link')).toBeNull();
  fireEvent.click(row.getByRole('button', { name: '选定' }));
  const link = await row.findByRole('link', { name: '前往店铺' });
  expect(navigateToStorefront).not.toHaveBeenCalled();
  fireEvent.click(link);
  await waitFor(() => expect(navigateToStorefront).toHaveBeenCalledWith('https://dpurl.cn/hXHjBhrz'));
  expect(open).not.toHaveBeenCalled();
  expect(navigateToStorefront).toHaveBeenCalledTimes(1);
  expect(row.getByRole('button', { name: '取消选定' })).toBeVisible();
  expect(link).toHaveAttribute('href', 'https://dpurl.cn/hXHjBhrz');
  expect(link).not.toHaveAttribute('target');
  const selectionPosts = calls.filter(call => call.method === 'POST' && call.url.endsWith('/selections'));
  expect(selectionPosts).toHaveLength(2);
  expect(selectionPosts[0]!.body).toEqual(selectionPosts[1]!.body);
});

it('restores the same candidate view on browser Back without redirecting or recording again', async () => {
  window.history.replaceState({ other: 'preserved', wteTab: { accountId: 'a', tab: 'candidates' } }, '', '/preview');
  const length = window.history.length;
  const { calls } = server({
    groups: [{ id: 'g1', name: '午餐', position: 0, shops: [] }, { id: 'g2', name: '晚餐', position: 1, shops: [] }],
    items: [{ groupId: 'g2', dish: burger }, { groupId: 'g2', dish: noodle }],
  });
  const onGroupChange = vi.fn();
  const page = <CandidatesPage accountId="a" groupId="g1" onGroupChange={onGroupChange} onHome={vi.fn()} />;
  const first = render(page);
  fireEvent.click(await screen.findByRole('button', { name: '晚餐，2道菜' }));
  fireEvent.click(screen.getByRole('button', { name: '美团' }));
  fireEvent.click(screen.getByRole('button', { name: '价格' }));
  document.documentElement.scrollTop = 320;
  fireEvent.click(screen.getByRole('button', { name: '选定' }));
  fireEvent.click(await screen.findByRole('link', { name: '前往店铺' }));
  await waitFor(() => expect(navigateToStorefront).toHaveBeenCalledWith(storeUrl));
  expect(window.history.length).toBe(length);
  expect(window.history.state.other).toBe('preserved');
  expect(JSON.stringify(window.history.state)).not.toContain('dpurl.cn');
  first.unmount();

  // 浏览器丢弃了原页面，后退时根据同一历史项重建组件；共享的分组偏好可能已改变。
  document.documentElement.scrollTop = 0;
  onGroupChange.mockClear();
  const back = render(page);
  const link = await screen.findByRole('link', { name: '前往店铺' });
  expect(link).toHaveAttribute('href', storeUrl);
  expect(link).not.toHaveAttribute('target');
  expect(screen.getByRole('button', { name: '取消选定' })).toBeVisible();
  expect(screen.getByRole('button', { name: '晚餐，2道菜', pressed: true })).toBeVisible();
  expect(onGroupChange).toHaveBeenCalledWith('g2');
  expect(screen.getByRole('button', { name: '美团', pressed: true })).toBeVisible();
  expect(screen.getByRole('button', { name: '价格', pressed: true })).toBeVisible();
  expect(document.documentElement.scrollTop).toBe(320);
  document.documentElement.scrollTop = 500;
  link.addEventListener('click', event => event.preventDefault(), { once: true });
  fireEvent.click(link);
  back.unmount();

  document.documentElement.scrollTop = 0;
  const again = render(page);
  expect(await screen.findByRole('link', { name: '前往店铺' })).toHaveAttribute('href', storeUrl);
  expect(document.documentElement.scrollTop).toBe(500);
  expect(navigateToStorefront).toHaveBeenCalledOnce();
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(1);
  again.unmount();

  render(<CandidatesPage accountId="b" groupId="g2" onHome={vi.fn()} />);
  expect(await screen.findByRole('button', { name: '不限', pressed: true })).toBeVisible();
  expect(screen.queryByRole('button', { name: '取消选定' })).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
});

const posted = (calls: { method: string; url: string; body?: unknown }[]) =>
  calls.filter(call => call.method === 'POST' && call.url.endsWith('/selections')).map(call => call.body as { requestId: string; dishIds: string[] });
const deletedRecords = (calls: { method: string; url: string }[]) =>
  calls.filter(call => call.method === 'DELETE' && call.url.includes('/records/')).map(call => call.url.split('/records/')[1]);

it('keeps one final choice: switching removes the previous record first, and a failed removal keeps it', async () => {
  window.history.replaceState({ wteTab: { accountId: 'a', tab: 'candidates' } }, '');
  let failDelete = false;
  const { calls } = server({ items: [{ groupId: 'g1', dish: burger }, { groupId: 'g1', dish: noodle }],
    fail: method => {
      if (method !== 'DELETE' || !failDelete) return undefined;
      failDelete = false;
      return Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 });
    } });
  render(<CandidatesPage accountId="a" onHome={vi.fn()} />);
  const burgerRow = () => within(offerRow('塔斯汀（美团）')), noodleRow = () => within(offerRow('面面俱到（饿了么）'));
  await screen.findByRole('group', { name: '塔斯汀（美团）' });
  fireEvent.click(burgerRow().getByRole('button', { name: '选定' }));
  await burgerRow().findByRole('link', { name: '前往店铺' });
  const first = posted(calls)[0]!.requestId;

  failDelete = true;
  fireEvent.click(noodleRow().getByRole('button', { name: '选定' }));
  await screen.findByText('服务正忙，请稍后重试。');
  expect(burgerRow().getByRole('link', { name: '前往店铺' })).toBeVisible();
  expect(posted(calls)).toHaveLength(1);

  fireEvent.click(noodleRow().getByRole('button', { name: '选定' }));
  await noodleRow().findByRole('link', { name: '前往店铺' });
  expect(screen.getAllByRole('link', { name: '前往店铺' })).toHaveLength(1);
  expect(deletedRecords(calls)).toEqual([`record-${first}`, `record-${first}`]);

  // 换回塔斯汀：撤掉面面俱到，塔斯汀记新的一条。
  fireEvent.click(burgerRow().getByRole('button', { name: '选定' }));
  await burgerRow().findByRole('link', { name: '前往店铺' });
  const ids = posted(calls).map(body => body.requestId);
  expect(ids).toHaveLength(3);
  expect(new Set(ids).size).toBe(3);
  expect(deletedRecords(calls).at(-1)).toBe(`record-${ids[1]}`);
  expect(noodleRow().getByRole('button', { name: '选定' })).toBeEnabled();
  expect(navigateToStorefront).not.toHaveBeenCalled();
});

it('replaces the record when dishes of the chosen shop change and it is chosen again', async () => {
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice }] });
  render(<CandidatesPage accountId="a" onHome={vi.fn()} />);
  const row = () => within(offerRow('谷香小馆（美团）'));
  await screen.findByRole('group', { name: '谷香小馆（美团）' });
  fireEvent.click(row().getByRole('button', { name: '选定' }));
  await row().findByRole('button', { name: '已选定' });
  // 份数变化不影响已选定。
  fireEvent.click(screen.getByRole('button', { name: '增加一份：鸡腿饭' }));
  expect(row().getByRole('button', { name: '已选定' })).toBeVisible();
  vi.mocked(fetch).mockClear();
  cleanup();
  server({ items: [{ groupId: 'g1', dish: rice }, { groupId: 'g1', dish: soup }] });
  const calls2 = vi.mocked(fetch).mock.calls;
  render(<CandidatesPage accountId="a" onHome={vi.fn()} />);
  // 菜品变了：需要重新选定，此时撤掉上一条。
  await screen.findByRole('heading', { name: '紫菜汤' });
  fireEvent.click(row().getByRole('button', { name: '选定' }));
  await row().findByRole('button', { name: '已选定' });
  const first = posted(calls)[0]!.requestId;
  expect(calls2.some(([url, init]) => init?.method === 'DELETE' && String(url).endsWith(`/records/record-${first}`))).toBe(true);
  expect(screen.getAllByText('已选定')).toHaveLength(1);
});

it('keeps the pick per account across page switches, and drops it after deletion elsewhere or after the meal', async () => {
  const { calls } = server({ items: [{ groupId: 'g1', dish: burger }], fail: (method, url) =>
    method === 'DELETE' && url.endsWith('/records/gone') ? Response.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }) : undefined });
  const open = (accountId = 'a') => {
    window.history.replaceState({ wteTab: { accountId, tab: 'candidates' } }, '');
    return render(<CandidatesPage accountId={accountId} onHome={vi.fn()} />);
  };
  let view = open();
  fireEvent.click(await screen.findByRole('button', { name: '选定' }));
  await screen.findByRole('link', { name: '前往店铺' });
  view.unmount();
  // 另一个账号在同一浏览器打开候选页，不影响 a 的选定。
  view = open('b');
  expect(await screen.findByRole('button', { name: '选定' })).toBeEnabled();
  view.unmount();
  view = open();
  expect(await screen.findByRole('link', { name: '前往店铺' })).toHaveAttribute('href', storeUrl);
  expect(screen.getByRole('button', { name: '取消选定' })).toBeVisible();
  view.unmount();

  forgetPickedRecord('a', 'another-record');
  forgetPickedRecord('b', `record-${posted(calls)[0]!.requestId}`);
  expect(localStorage.getItem('wte.candidatePick.a')).not.toBeNull();
  forgetPickedRecord('a', `record-${posted(calls)[0]!.requestId}`);
  view = open();
  fireEvent.click(await screen.findByRole('button', { name: '选定' }));
  await screen.findByRole('link', { name: '前往店铺' });
  view.unmount();

  // 记录已不存在时也能取消，不会卡在已选定。
  localStorage.setItem('wte.candidatePick.a', JSON.stringify({ ...JSON.parse(localStorage.getItem('wte.candidatePick.a')!), recordId: 'gone' }));
  view = open();
  fireEvent.click(await screen.findByRole('button', { name: '取消选定' }));
  await screen.findByRole('button', { name: '选定' });
  expect(screen.queryByRole('alert')).toBeNull();
  view.unmount();

  fireEvent.click((open(), await screen.findByRole('button', { name: '选定' })));
  await screen.findByRole('link', { name: '前往店铺' });
  cleanup();
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5 * 60 * 60 * 1000);
  try {
    open();
    expect(await screen.findByRole('button', { name: '选定' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '取消选定' })).toBeNull();
  } finally { now.mockRestore(); }
  expect(new Set(posted(calls).map(body => body.requestId)).size).toBe(posted(calls).length);
});

it('cancels a selection with its record, stays selected on failure, and records a new choice afterwards', async () => {
  window.history.replaceState({ other: 'preserved', wteTab: { accountId: 'a', tab: 'candidates' } }, '');
  let failures = 1;
  const { calls } = server({ items: [{ groupId: 'g1', dish: burger }], fail: method => method === 'DELETE' && failures-- > 0
    ? Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 }) : undefined });
  const page = <CandidatesPage accountId="a" onHome={vi.fn()} />;
  const first = render(page);
  fireEvent.click(await screen.findByRole('button', { name: '选定' }));
  await screen.findByRole('link', { name: '前往店铺' });
  first.unmount();
  // 从店铺返回、页面重建后也能取消。
  const back = render(page);
  fireEvent.click(await screen.findByRole('button', { name: '取消选定' }));
  await screen.findByText('服务正忙，请稍后重试。');
  expect(screen.getByRole('link', { name: '前往店铺' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '取消选定' }));
  await screen.findByRole('button', { name: '选定' });
  expect(screen.queryByRole('button', { name: '取消选定' })).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  const posts = () => calls.filter(call => call.method === 'POST').map(call => call.body as { requestId: string });
  expect(deletedRecords(calls)).toEqual([`record-${posts()[0]!.requestId}`, `record-${posts()[0]!.requestId}`]);
  expect(window.history.state).toEqual({ other: 'preserved', wteTab: { accountId: 'a', tab: 'candidates' } });
  back.unmount();

  render(page);
  fireEvent.click(await screen.findByRole('button', { name: '选定' }));
  await screen.findByRole('link', { name: '前往店铺' });
  expect(posts()).toHaveLength(2);
  expect(posts()[1]!.requestId).not.toBe(posts()[0]!.requestId);
});

it('restores the same cross-group random result on Back and shares one selection with its shop card', async () => {
  window.history.replaceState({ wteTab: { accountId: 'a', tab: 'candidates' } }, '');
  const { calls } = server({
    groups: [{ id: 'g1', name: '午餐', position: 0, shops: [] }, { id: 'g2', name: '晚餐', position: 1, shops: [] }],
    items: [{ groupId: 'g1', dish: noodle }, { groupId: 'g2', dish: burger }],
  });
  const page = <CandidatesPage accountId="a" groupId="g1" onHome={vi.fn()} />;
  const first = render(page);
  const dice = await screen.findByRole('button', { name: '随机选一个' });
  const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9);
  try { fireEvent.click(dice); } finally { randomSpy.mockRestore(); }
  const dialog = screen.getByRole('dialog');
  dialog.scrollTop = 190;
  fireEvent.click(within(dialog).getByRole('button', { name: '选定' }));
  fireEvent.click(await within(dialog).findByRole('link', { name: '前往店铺' }));
  await waitFor(() => expect(navigateToStorefront).toHaveBeenCalledWith(storeUrl));
  first.unmount();

  render(page);
  const restored = await screen.findByRole('dialog', { name: '随机结果 · 晚餐' });
  expect(restored.scrollTop).toBe(190);
  const result = within(restored);
  expect(result.getByRole('button', { name: '取消选定' })).toBeVisible();
  expect(result.getByRole('link', { name: '前往店铺' })).toHaveAttribute('href', storeUrl);
  expect(screen.getByRole('button', { name: '午餐，1道菜', pressed: true })).toBeVisible();
  fireEvent.click(result.getByRole('button', { name: '查看该分组' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  const row = within(offerRow('塔斯汀（美团）'));
  expect(row.getByRole('button', { name: '取消选定' })).toBeVisible();
  expect(row.getByRole('link', { name: '前往店铺' })).toHaveAttribute('href', storeUrl);
  expect(navigateToStorefront).toHaveBeenCalledOnce();
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(1);
});

it('hands the chosen dish and quantity to the installed cart helper once and links directly on Back', async () => {
  const id = '44999d17-716d-4191-868d-bcb3c2b7a45b';
  const dish = { ...rice, name: '黑椒意大利面 一份', shop: { ...guxiang, name: '超模厨房',
    platformListings: [{ ...guxiang.platformListings[0]!, id }] }, offers: [offer('o1m', id, 'MEITUAN', 300, 0)] };
  document.documentElement.dataset.wteCart = '1';
  window.history.replaceState({ wteTab: { accountId: 'a', tab: 'candidates' } }, '');
  try {
    server({ items: [{ groupId: 'g1', dish, quantity: 2 }] });
    const page = <CandidatesPage accountId="a" onHome={vi.fn()} />;
    const first = render(page);
    fireEvent.click(await screen.findByRole('button', { name: '选定' }));
    const link = await screen.findByRole('link', { name: '前往店铺' });
    expect(navigateToStorefront).not.toHaveBeenCalled();
    fireEvent.click(link);
    await waitFor(() => expect(navigateToStorefront).toHaveBeenCalledTimes(1));
    const url = new URL(vi.mocked(navigateToStorefront).mock.calls[0]![0]);
    expect(url.pathname).toBe('/cart-transfer.html');
    expect(JSON.parse(decodeURIComponent(url.hash.slice(1)))).toEqual({
      listing: id, time: expect.any(Number), items: [{ name: dish.name, quantity: 2 }],
    });
    first.unmount();
    render(page);
    expect(await screen.findByRole('link', { name: '前往店铺' })).toHaveAttribute('href', 'https://dpurl.cn/hXHjBhrz');
    expect(navigateToStorefront).toHaveBeenCalledOnce();
  } finally { delete document.documentElement.dataset.wteCart; }
});

it('waits for queued quantity updates before navigating away from candidates', async () => {
  let finish!: () => void;
  const delayed = new Promise<void>(resolve => { finish = resolve; });
  const { calls } = server({ items: [{ groupId: 'g1', dish: burger }], fail: method =>
    method === 'PATCH' ? delayed.then(() => Response.json({ data: {} })) : undefined });
  render(<CandidatesPage onHome={vi.fn()} />);
  const plus = await screen.findByRole('button', { name: '增加一份：中国汉堡' });
  fireEvent.click(screen.getByRole('button', { name: '选定' }));
  const link = await screen.findByRole('link', { name: '前往店铺' });
  fireEvent.click(plus);
  fireEvent.click(plus);
  fireEvent.click(link);
  await waitFor(() => expect(calls.some(call => call.method === 'PATCH')).toBe(true));
  expect(navigateToStorefront).not.toHaveBeenCalled();
  await act(async () => finish());
  await waitFor(() => expect(navigateToStorefront).toHaveBeenCalledWith(storeUrl));
  expect(calls.filter(call => call.method === 'PATCH').map(call => call.body)).toEqual([{ quantity: 2 }, { quantity: 3 }]);
});

it('does not open a shop after the user leaves candidates while the save is pending', async () => {
  let finish!: (response: Response) => void;
  const delayed = new Promise<Response>(resolve => { finish = resolve; });
  const { calls } = server({ items: [{ groupId: 'g1', dish: burger }], fail: method => method === 'POST' ? delayed : undefined });
  const page = render(<CandidatesPage onHome={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '选定' }));
  await waitFor(() => expect(calls.some(call => call.method === 'POST')).toBe(true));
  page.unmount();
  await act(async () => finish(Response.json({ data: {} }, { status: 201 })));
  expect(navigateToStorefront).not.toHaveBeenCalled();
});

it('records the chosen shop and platform right away without a notice, and reuses the request ID on retry', async () => {
  let failures = 1;
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice }, { groupId: 'g1', dish: noodle }],
    fail: (method, url) => method === 'POST' && url.endsWith('/selections') && failures-- > 0 ? Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 }) : undefined });
  render(<CandidatesPage onHome={() => {}} />);
  const row = () => within(offerRow('谷香小馆（美团）'));
  await screen.findByRole('group', { name: '谷香小馆（美团）' });
  fireEvent.click(row().getByRole('button', { name: '选定' }));
  expect(await screen.findByText('服务正忙，请稍后重试。')).toBeVisible();
  fireEvent.click(row().getByRole('button', { name: '选定' }));
  await waitFor(() => expect(row().getByRole('button', { name: '已选定' })).toBeDisabled());
  expect(row().getAllByText('已选定')).toHaveLength(1);
  expect(row().queryByRole('link')).toBeNull();
  expect(screen.queryByText(/已记录/)).not.toBeInTheDocument();
  expect(navigateToStorefront).not.toHaveBeenCalled();
  const posts = calls.filter(call => call.method === 'POST' && call.url.endsWith('/selections'));
  expect(posts).toHaveLength(2);
  expect(posts[0]!.body).toEqual(posts[1]!.body);
  expect(posts[0]!.body).toEqual({ requestId: expect.any(String), shopId: 'shop-1', shopListingId: 'shop-1-m', dishIds: ['dish-1'], recordAlternatives: true });
  // 选定后这组还在，别的店、别的平台照样能选。
  expect(screen.getByRole('heading', { name: '鸡腿饭' })).toBeVisible();
  expect(within(offerRow('谷香小馆（饿了么）')).getByRole('button', { name: '选定' })).toBeEnabled();
});

it('removes a zero quantity immediately and restores only the failed row without locking the rest of the group', async () => {
  let rejectDelete!: (result: Response) => void;
  const delayed = new Promise<Response>(resolve => { rejectDelete = resolve; });
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice }, { groupId: 'g1', dish: soup }],
    fail: method => method === 'DELETE' ? delayed : undefined });
  render(<CandidatesPage onHome={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '移出候选：鸡腿饭' }));
  expect(screen.queryByRole('heading', { name: '鸡腿饭' })).toBeNull();
  expect(screen.getByRole('button', { name: '分组1，1道菜' })).toBeEnabled();
  expect(within(offerRow('谷香小馆（美团）')).getByText('¥8.00')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '增加一份：紫菜汤' }));
  expect(screen.getByRole('group', { name: '紫菜汤的份数' })).toHaveTextContent('2');
  await waitFor(() => expect(calls.some(call => call.method === 'DELETE')).toBe(true));
  rejectDelete(Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 }));
  expect(await screen.findByRole('alert')).toHaveTextContent('服务正忙');
  expect(screen.getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual(['鸡腿饭', '紫菜汤']);
  expect(screen.getByRole('group', { name: '紫菜汤的份数' })).toHaveTextContent('2');
  expect(screen.getByRole('button', { name: /^撤销/ })).toBeDisabled();
});

it('undoes removals one at a time from the corner button, newest first, back to the same place and quantity', async () => {
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice, quantity: 2 }, { groupId: 'g1', dish: soup }] });
  render(<CandidatesPage onHome={() => {}} />);
  const undo = () => screen.getByRole('button', { name: /^撤销/ });
  await screen.findByRole('heading', { name: '鸡腿饭' });
  expect(undo()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '移除鸡腿饭' }));
  await waitFor(() => expect(screen.queryByRole('heading', { name: '鸡腿饭' })).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: '移出候选：紫菜汤' }));
  expect(await screen.findByText('本组暂无菜品')).toBeVisible();
  expect(undo()).toHaveAccessibleName('撤销移除紫菜汤');
  fireEvent.click(undo());
  expect(await screen.findByRole('heading', { name: '紫菜汤' })).toBeVisible();
  await waitFor(() => expect(undo()).toHaveAccessibleName('撤销移除鸡腿饭'));
  fireEvent.click(undo());
  expect(await screen.findByRole('group', { name: '鸡腿饭的份数' })).toHaveTextContent('2');
  await waitFor(() => expect(undo()).toBeDisabled());
  expect(screen.getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual(['鸡腿饭', '紫菜汤']);
  expect(calls.filter(call => call.url.includes('/restore')).map(call => call.url))
    .toEqual(['/api/v1/candidates/dish-2/restore?groupId=g1', '/api/v1/candidates/dish-1/restore?groupId=g1']);
});

it('switches and creates groups, keeps quantities per group and only offers a random pick between filled groups', async () => {
  const onGroupChange = vi.fn();
  server({ groups: [{ id: 'g1', name: '分组1', position: 0, shops: [] }, { id: 'g2', name: '和室友', position: 1, shops: [] }],
    items: [{ groupId: 'g1', dish: rice }, { groupId: 'g2', dish: rice, quantity: 3 }] });
  render(<CandidatesPage onHome={() => {}} groupId="g2" onGroupChange={onGroupChange} />);
  const tabs = within(await screen.findByRole('group', { name: '候选分组' }));
  expect(tabs.getByRole('button', { name: '和室友，1道菜' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('group', { name: '鸡腿饭的份数' })).toHaveTextContent('3');
  fireEvent.click(tabs.getByRole('button', { name: '分组1，1道菜' }));
  expect(onGroupChange).toHaveBeenLastCalledWith('g1');
  expect(screen.getByRole('group', { name: '鸡腿饭的份数' })).toHaveTextContent('1');
  expect(screen.getByRole('button', { name: '随机选一个' })).toBeVisible();
  fireEvent.click(tabs.getByRole('button', { name: '新建分组' }));
  await waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith('g3'));
  expect(await screen.findByText('本组暂无菜品')).toBeVisible();
  expect(screen.getByText('点击菜品旁的“+”即可添加')).toBeVisible();
  expect(screen.getByRole('button', { name: '前往首页' })).toBeEnabled();
  expect(screen.queryByRole('list', { name: '可选店铺' })).not.toBeInTheDocument();
});

it('keeps a dish whose removal failed, and renames and deletes the group from its tab', async () => {
  let removals = 0;
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice }],
    fail: (method, url) => method === 'DELETE' && url.includes('/candidates/') && removals++ === 0 ? Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 }) : undefined });
  render(<CandidatesPage onHome={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '移出候选：鸡腿饭' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('服务正忙');
  expect(screen.getByRole('heading', { name: '鸡腿饭' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '移出候选：鸡腿饭' }));
  expect(await screen.findByText('本组暂无菜品')).toBeVisible();
  expect(calls.filter(call => call.method === 'DELETE').map(call => call.url)).toEqual(['/api/v1/candidates/dish-1?groupId=g1', '/api/v1/candidates/dish-1?groupId=g1']);

  fireEvent.doubleClick(tab('分组1，0道菜'));
  fireEvent.change(screen.getByRole('textbox', { name: '分组名称' }), { target: { value: ' 宵夜 ' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('button', { name: '宵夜，0道菜' })).toBeVisible();
  expect(await screen.findByText('保存成功')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '删除分组「宵夜」' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: '删除「宵夜」？' })).getByRole('button', { name: '确认删除' }));
  expect(await screen.findByRole('button', { name: '分组1，0道菜' })).toBeVisible();
  expect(calls).toContainEqual({ method: 'PATCH', url: '/api/v1/candidate-groups/g1', body: { name: '宵夜' } });
});

it('only confirms a group rename after a successful save and keeps a failed name for retry', async () => {
  let failed = false;
  server({ items: [], fail(method) {
    if (method !== 'PATCH' || failed) return;
    failed = true;
    return Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 });
  } });
  render(<CandidatesPage onHome={() => {}} />);
  await screen.findByText('本组暂无菜品');
  fireEvent.doubleClick(tab('分组1，0道菜'));
  const input = screen.getByRole('textbox', { name: '分组名称' });
  fireEvent.change(input, { target: { value: '早餐' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('服务正忙');
  expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
  expect(input).toHaveValue('早餐');
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByText('保存成功')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

const mealGroups = () => ['早饭', '午餐', '晚餐'].map((name, i) => ({ id: `g${i + 1}`, name, position: i, shops: [] }));
const tab = (name: string) => screen.getByRole('button', { name });
const order = () => [...document.querySelectorAll('.group-tab-slot span')].map(node => node.textContent);
const finger = (clientX: number) => ({ pointerId: 1, pointerType: 'touch', button: 0, clientX, clientY: 28 });
function layoutTabs() {
  // jsdom 没有排版，模拟三个不同宽度的标签及右侧的加号。
  const widths = [80, 105, 92, 40];
  let left = 0;
  document.querySelectorAll('.group-tab-slot, .group-tab--add').forEach((el, i) => {
    const width = widths[i]!;
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ left, top: 0, width, height: 44 } as DOMRect);
    left += width;
  });
}

it('opens rename on two taps of the same tab, even when the newly visible close button moves under the finger', async () => {
  const { calls } = server({ groups: mealGroups() });
  render(<CandidatesPage onHome={vi.fn()} />);
  const lunch = await screen.findByRole('button', { name: '午餐，0道菜' });
  const tap = { detail: 1, clientX: 150, clientY: 28 };
  fireEvent.click(tab('早饭，0道菜'), tap);
  fireEvent.click(lunch, tap);
  expect(lunch).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(tab('删除分组「午餐」'), { ...tap, clientX: 152 });
  const input = screen.getByRole('textbox', { name: '分组名称' });
  expect(input).toHaveFocus();
  expect(input).toHaveValue('午餐');
  expect(tab('保存')).toBeDisabled();
  fireEvent.change(input, { target: { value: '  ' } });
  expect(tab('保存')).toBeDisabled();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(lunch, tap);
  fireEvent.click(lunch, tap);
  fireEvent.change(screen.getByLabelText('分组名称'), { target: { value: '  午饭  ' } });
  fireEvent.click(tab('保存'));
  expect(await screen.findByText('保存成功')).toBeVisible();
  expect(tab('午饭，0道菜')).toHaveAttribute('aria-pressed', 'true');
  expect(calls.filter(call => call.method !== 'GET')).toEqual([{ method: 'PATCH', url: '/api/v1/candidate-groups/g2', body: { name: '午饭' } }]);
});

it('supports F2 on a non-selected tab and cancels a rename without saving', async () => {
  const { calls } = server({ groups: mealGroups() });
  render(<CandidatesPage onHome={vi.fn()} />);
  const dinner = await screen.findByRole('button', { name: '晚餐，0道菜' });
  fireEvent.keyDown(dinner, { key: 'F2' });
  expect(dinner).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('分组名称')).toHaveValue('晚餐');
  fireEvent.change(screen.getByLabelText('分组名称'), { target: { value: '夜宵' } });
  fireEvent.click(tab('取消'));
  expect(dinner).toHaveTextContent('晚餐');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(calls.every(call => call.method === 'GET')).toBe(true);
});

it('keeps clear outside the scrolling strip, confirms the active group and preserves its tab and other groups', async () => {
  const { calls } = server({ groups: mealGroups(), items: [{ groupId: 'g1', dish: rice }, { groupId: 'g2', dish: soup }] });
  render(<CandidatesPage onHome={vi.fn()} />);
  const clear = await screen.findByRole('button', { name: '清空本组' });
  const strip = screen.getByRole('group', { name: '候选分组' });
  expect(strip.nextElementSibling).toBe(clear);
  fireEvent.click(tab('晚餐，0道菜'));
  expect(clear).toBeDisabled();
  fireEvent.click(tab('午餐，1道菜'));
  expect(clear).toBeEnabled();
  fireEvent.click(clear);
  expect(screen.getByRole('dialog', { name: '清空「午餐」？' })).toBeVisible();
  fireEvent.click(tab('取消'));
  expect(calls.some(call => call.method === 'DELETE')).toBe(false);
  fireEvent.click(clear);
  fireEvent.click(tab('确认清空'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(clear).toBeDisabled();
  expect(tab('午餐，0道菜')).toHaveAttribute('aria-pressed', 'true');
  expect(tab('早饭，1道菜')).toBeVisible();
  expect(calls.filter(call => call.method === 'DELETE').map(call => call.url)).toEqual(['/api/v1/candidates?groupId=g2']);
});

it('holds any tab, previews sibling movement and saves once on release without switching the group or editing its name', async () => {
  const { calls } = server({ groups: mealGroups(), items: [{ groupId: 'g2', dish: rice }] });
  render(<CandidatesPage onHome={vi.fn()} groupId="g2" />);
  await screen.findByRole('button', { name: '午餐，1道菜' });
  expect(screen.queryByText(/管理|完成|前移|后移/)).toBeNull();
  layoutTabs();
  const breakfast = tab('早饭，0道菜');
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(breakfast, finger(38));
    act(() => vi.advanceTimersByTime(310));
    expect(document.querySelector('.group-tab--floating')).toHaveTextContent('早饭');
    fireEvent.pointerMove(breakfast, finger(245));
    expect(tab('午餐，1道菜').parentElement).toHaveStyle({ transform: 'translateX(-80px)' });
    expect(tab('晚餐，0道菜').parentElement).toHaveStyle({ transform: 'translateX(-80px)' });
    expect(calls.some(call => call.method === 'PUT')).toBe(false);
    fireEvent.pointerUp(breakfast, finger(245));
    fireEvent.click(breakfast, { detail: 1 });
  } finally { vi.useRealTimers(); }
  await waitFor(() => expect(tab('新建分组')).toBeEnabled());
  expect(order()).toEqual(['午餐', '晚餐', '早饭']);
  expect(calls.filter(call => call.method === 'PUT')).toMatchObject([{ body: { groupIds: ['g2', 'g3', 'g1'] } }]);
  expect(tab('午餐，1道菜')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(calls.some(call => call.method === 'PATCH')).toBe(false);
});

it('does not switch or edit on quick swipes, cancelled drags or a long press without movement', async () => {
  const { calls } = server({ groups: mealGroups() });
  render(<CandidatesPage onHome={vi.fn()} />);
  const dinner = await screen.findByRole('button', { name: '晚餐，0道菜' });
  layoutTabs();
  vi.useFakeTimers();
  try {
    const hold = () => act(() => vi.advanceTimersByTime(310));
    fireEvent.pointerDown(dinner, finger(240)); fireEvent.pointerMove(dinner, finger(30)); hold();
    expect(document.querySelector('.group-tab--floating')).toBeNull();
    fireEvent.pointerUp(dinner, finger(30));
    fireEvent.click(dinner, { detail: 1 });
    fireEvent.pointerDown(dinner, finger(240)); hold(); fireEvent.pointerMove(dinner, finger(30));
    expect(tab('早饭，0道菜').parentElement).toHaveStyle({ transform: 'translateX(92px)' });
    fireEvent.pointerCancel(dinner, finger(30));
    expect(document.querySelector('.group-tab--floating')).toBeNull();
    fireEvent.pointerDown(dinner, finger(240)); hold(); fireEvent.pointerUp(dinner, finger(240));
    fireEvent.click(dinner, { detail: 1 });
    fireEvent.doubleClick(dinner);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tab('早饭，0道菜')).toHaveAttribute('aria-pressed', 'true');
  } finally { vi.useRealTimers(); }
  expect(order()).toEqual(['早饭', '午餐', '晚餐']);
  expect(calls.some(call => call.method === 'PUT')).toBe(false);
});

it('restores the previous order and selected tab on a rejected keyboard reorder', async () => {
  server({ groups: mealGroups(), fail: method => method === 'PUT' ? Response.json({ error: { code: 'CANDIDATE_STATE_CONFLICT', message: 'conflict' } }, { status: 409 }) : undefined });
  render(<CandidatesPage onHome={vi.fn()} />);
  await screen.findByRole('button', { name: '早饭，0道菜' });
  fireEvent.keyDown(tab('午餐，0道菜'), { altKey: true, key: 'ArrowLeft' });
  expect(order()).toEqual(['午餐', '早饭', '晚餐']);
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(order()).toEqual(['早饭', '午餐', '晚餐']);
  expect(tab('早饭，0道菜')).toHaveAttribute('aria-pressed', 'true');
});

it('shows a single close button only on the current tab, including after consecutive deletions', async () => {
  const { calls } = server({ groups: mealGroups() });
  render(<CandidatesPage onHome={vi.fn()} groupId="g2" />);
  await screen.findByRole('button', { name: '午餐，0道菜' });
  expect(screen.queryByRole('button', { name: '管理' })).toBeNull();
  expect(screen.queryByText('删除本组')).toBeNull();
  fireEvent.click(tab('删除分组「午餐」'));
  fireEvent.click(tab('取消'));
  expect(calls.some(call => call.method === 'DELETE')).toBe(false);
  for (const [name, next] of [['午餐', '早饭'], ['早饭', '晚餐']] as const) {
    expect(screen.getAllByRole('button', { name: /删除分组/ })).toHaveLength(1);
    const close = tab(`删除分组「${name}」`);
    expect(close).toHaveTextContent(/^$/);
    expect(close.parentElement).toBe(tab(`${name}，0道菜`).parentElement);
    fireEvent.click(close);
    const dialog = screen.getByRole('dialog', { name: `删除「${name}」？` });
    fireEvent.click(within(dialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(tab(`删除分组「${next}」`)).toBeEnabled();
    expect(tab(`${next}，0道菜`)).toHaveAttribute('aria-pressed', 'true');
  }
  expect(calls.filter(call => call.method === 'DELETE')).toHaveLength(2);
  expect(screen.getAllByRole('button', { name: /删除分组/ })).toHaveLength(1);
  expect(screen.queryByLabelText('分组名称')).toBeNull();
});

it('keeps the empty-state home button and never renders a bottom 返回首页 button', async () => {
  const onHome = vi.fn();
  server({ groups: mealGroups(), items: [{ groupId: 'g2', dish: rice }] });
  render(<CandidatesPage onHome={onHome} groupId="g1" />);
  await screen.findByRole('button', { name: '前往首页' });
  expect(screen.queryByRole('button', { name: '返回首页' })).toBeNull();
  fireEvent.click(tab('午餐，1道菜'));
  expect(screen.queryByRole('button', { name: '返回首页' })).toBeNull();
  expect(screen.queryByRole('button', { name: '前往首页' })).toBeNull();
  fireEvent.click(tab('晚餐，0道菜'));
  expect(screen.queryByRole('button', { name: '返回首页' })).toBeNull();
  fireEvent.click(tab('前往首页'));
  expect(onHome).toHaveBeenCalledOnce();
});

it('shows the floating dice across shops and groups, respects platform filtering, and rolls without repeating in a popup', async () => {
  server({ items: [{ groupId: 'g1', dish: rice }, { groupId: 'g1', dish: noodle }] });
  const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    render(<CandidatesPage onHome={() => {}} />);
    const dice = await screen.findByRole('button', { name: '随机选一个' });
    expect(dice).toHaveTextContent(/^$/);
    // 筛选美团后只剩谷香小馆一家，不足两项时隐藏骰子。
    fireEvent.click(within(screen.getByRole('group', { name: '平台' })).getByRole('button', { name: '美团' }));
    expect(screen.queryByRole('button', { name: '随机选一个' })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: '平台' })).getByRole('button', { name: '不限' }));
    fireEvent.click(screen.getByRole('button', { name: '随机选一个' }));
    const dialog = screen.getByRole('dialog', { name: '随机结果' });
    const first = within(dialog).getByRole('article').getAttribute('aria-label');
    expect(['面面俱到', '谷香小馆']).toContain(first);
    // 再次点击“换一个”排除刚抽中的那家。
    fireEvent.click(within(dialog).getByRole('button', { name: '换一个' }));
    const second = within(dialog).getByRole('article').getAttribute('aria-label');
    expect(second).not.toBe(first);
    expect(['面面俱到', '谷香小馆']).toContain(second);
  } finally { randomSpy.mockRestore(); }
});

it('treats the same shop in different groups as distinct random options and lets the user jump to that group or confirm directly', async () => {
  const onGroupChange = vi.fn();
  const { calls } = server({
    groups: [{ id: 'g1', name: '搭配一', position: 0, shops: [] }, { id: 'g2', name: '搭配二', position: 1, shops: [] }],
    items: [{ groupId: 'g1', dish: rice, quantity: 2 }, { groupId: 'g2', dish: soup }],
  });
  // Math.random = 0.9 抽中第二项（搭配二的谷香小馆）。
  const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9);
  try {
    render(<CandidatesPage onHome={() => {}} onGroupChange={onGroupChange} />);
    await screen.findByRole('button', { name: '随机选一个' });
    // 筛选美团时两组都有谷香小馆，仍可随机。
    fireEvent.click(within(screen.getByRole('group', { name: '平台' })).getByRole('button', { name: '美团' }));
    fireEvent.click(screen.getByRole('button', { name: '随机选一个' }));
    const dialog = screen.getByRole('dialog', { name: '随机结果 · 搭配二' });
    expect(within(dialog).getByRole('heading', { name: '紫菜汤' })).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: '选定' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '已选定' })).toBeDisabled());
    expect(calls.filter(call => call.method === 'POST' && call.url.endsWith('/selections'))[0]?.body).toEqual({
      requestId: expect.any(String), shopId: 'shop-1', shopListingId: 'shop-1-m', dishIds: ['dish-2'], recordAlternatives: true,
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '查看该分组' }));
    expect(onGroupChange).toHaveBeenLastCalledWith('g2');
    expect(screen.queryByRole('dialog')).toBeNull();
  } finally { randomSpy.mockRestore(); }
});

it('keeps the current group and ignores stale reads after a quantity edit during a pull', async () => {
  let stall = false;
  let respond!: (response: Response) => void;
  const { calls } = server({
    groups: ['g1', 'g2'].map((id, position) => ({ id, name: id, position, shops: [] })),
    items: [{ groupId: 'g2', dish: rice }],
    fail: (method, path) => stall && method === 'GET' && path.includes('/candidates?')
      ? new Promise(resolve => { respond = resolve; }) : undefined,
  });
  const surface = createRef<HTMLElement>();
  render(<main ref={surface}><CandidatesPage onHome={vi.fn()} groupId="g2" refreshSurface={surface} /></main>);
  const row = await screen.findByRole('group', { name: '鸡腿饭的份数' });
  const title = screen.getByRole('heading', { name: '我的候选' });
  const pull = () => {
    fireEvent.touchStart(title, { touches: [{ clientX: 100, clientY: 70 }] });
    fireEvent.touchMove(title, { touches: [{ clientX: 100, clientY: 170 }] });
    fireEvent.touchEnd(title, { touches: [] });
  };
  stall = true;
  calls.length = 0;
  await act(async () => pull());
  pull();
  expect(calls.filter(c => c.method === 'GET')).toHaveLength(3);
  expect(screen.getByText('正在刷新…')).toBeVisible();
  expect(row).toHaveTextContent('1');
  fireEvent.click(screen.getByRole('button', { name: '增加一份：鸡腿饭' }));
  expect(screen.queryByText('正在刷新…')).toBeNull();
  await act(async () => respond(Response.json({ data: { items: [], total: 0 } })));
  expect(row).toHaveTextContent('2');
  stall = false;
  await act(async () => pull());
  expect(screen.getByRole('button', { name: 'g2，1道菜' })).toHaveAttribute('aria-pressed', 'true');
  expect(row).toBeVisible();
  expect(row).toHaveTextContent('2');
});
