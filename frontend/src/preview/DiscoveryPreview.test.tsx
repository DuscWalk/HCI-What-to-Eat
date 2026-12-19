import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../test/pointerEvent';
import { DiscoveryPreview } from './DiscoveryPreview';
import { fetchDiscovery, fetchDishRecommendations } from '../api/discovery';
import { shops } from './catalog';
import { superModel } from './superModel';
import { includeLocalShop } from './includeLocalShop';
import { defaultSettings } from '../test/settingsFixture';

vi.mock('../api/discovery', async () => {
  const { shops } = await import('./catalog');
  const { rankPreviewDishes } = await import('./recommendations');
  return {
    fetchDiscovery: vi.fn(async ({ query, category, sort }) => shops.filter(shop =>
      (category === '全部美食' || shop.category === category) && [shop.name, shop.category, ...shop.dishes.map(dish => dish.name)].some(text => text.includes(query.trim())))
      .sort((a,b) => sort === '距离最近' ? a.distance-b.distance : sort === '评分优先' ? b.rating-a.rating : 0)),
    fetchDishRecommendations: vi.fn(async (conditions, offset, { pageSize = 3 } = {}) => {
      const all = rankPreviewDishes(shops, conditions);
      return { items: all.slice(offset, offset + pageSize), offset, pageSize, total: all.length };
    }),
  };
});

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  localStorage.clear();
});

// 连后端时首页先读分组；测试里只有一个“分组1”。
const GROUP = { id: 'group-1', name: '分组1', position: 0, shops: [] };
const groupsReply = (url: unknown) => String(url).includes('/candidate-groups') ? Response.json({ data: { items: [GROUP], limit: 10 } }) : null;

afterEach(() => {
  vi.useRealTimers();
});

async function openConnectedHome(autoPopupAfterSeconds: number | null) {
  // Fake time follows real time so loading still settles; wait() then jumps ahead.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let settings = { ...defaultSettings.settings, autoPopupAfterSeconds };
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url);
    const groups = groupsReply(url); if (groups) return groups;
    if (path.endsWith('/session')) return Response.json({ data: { expiresAt: '2026-12-29T00:00:00.000Z' } });
    if (path.endsWith('/me/settings')) {
      if (init?.method === 'PATCH') settings = { ...settings, ...JSON.parse(String(init.body)).settings };
      return Response.json({ data: { ...defaultSettings, settings } });
    }
    return Response.json({ data: { items: [], total: 0, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  });
  vi.stubGlobal('fetch', fetch);
  render(<DiscoveryPreview connectedCandidates />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/me/settings', { method: 'GET', credentials: 'include' }));
  await wait(100);
  return fetch;
}

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const helpDrawer = () => screen.queryByRole('dialog', { name: '帮我选' });

it('keeps the live shop separate from candidate IDs and opens only its own Meituan storefront', async () => {
  render(<DiscoveryPreview localShop={superModel} />);
  const enter = await screen.findByRole('button', { name: '进入' + superModel.name });
  const home = within(screen.getByRole('region', { name: '商家列表' }));
  expect(home.getAllByRole('article')).toHaveLength(shops.length + 1);
  expect(home.getByRole('button', { name: /查看Thai Kra pao泰式现炒打抛饭/ })).toBeVisible();
  expect(home.getByRole('button', { name: /查看优选·紫苏小煎鸡菠萝拌饭/ })).toBeVisible();
  expect(home.getByRole('button', { name: '加入候选：田园鸡肉饭' })).toBeEnabled();
  const link = home.getByRole('link', { name: /去美团外卖/ });
  expect(link).toHaveAttribute('href', 'https://dpurl.cn/hXHjBhrz');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  link.addEventListener('click', event => event.preventDefault());
  fireEvent.click(link);
  expect(screen.queryByRole('region', { name: '店内菜单' })).toBeNull();
  fireEvent.click(enter);
  const menu = within(screen.getByRole('region', { name: '店内菜单' }));
  expect(menu.getAllByRole('article')).toHaveLength(41);
  expect(menu.queryByRole('button', { name: /加入候选/ })).toBeNull();
  expect(menu.getByText('优选·紫苏小煎鸡菠萝拌饭（配鲜椒酱）')).toBeVisible();
  expect(screen.getByRole('link', { name: /去美团外卖/ })).toHaveAttribute('href', 'https://dpurl.cn/hXHjBhrz');
});

it('filters the local menu, prioritizes matching dishes and respects explicit sorting', () => {
  const filter = { category: '全部美食', query: '', sort: '综合推荐' };
  const list = [shops[0]!, { ...shops[1]!, distance: 3000, rating: 4 }];
  const found = includeLocalShop([], superModel, { ...filter, query: '打抛饭' });
  expect(found[0]?.nameMatchedDishIds).toEqual(['supermodel-16']);
  expect(includeLocalShop([], superModel, { ...filter, query: '超模厨房', category: '轻食沙拉' })).toHaveLength(1);
  expect(includeLocalShop([], superModel, { ...filter, category: '奶茶咖啡' })).toHaveLength(0);
  expect(includeLocalShop([], superModel, { ...filter, query: '无关商家' })).toHaveLength(0);
  for (const sort of ['评分优先', '距离最近']) {
    expect(includeLocalShop(list, superModel, { ...filter, sort }).map(s => s.id))
      .toEqual([list[0]!.id, superModel.id, list[1]!.id]);
  }
  expect(list).toHaveLength(2);
});

it('allows independent preset toggles and resets all preferences with 不限', async () => {
  render(<DiscoveryPreview />);
  fireEvent.click(await screen.findByRole('button', { name: '打开帮我选' }));
  const tastes = within(screen.getByRole('group', { name: '偏好' }));
  expect(tastes.getAllByRole('button').map(button => button.textContent))
    .toEqual(['不限', '家常', '清淡', '香辣', '酸辣', '甜口', '自定义']);
  for (const [taste, tasteTags] of [
    ['酸辣', ['酸辣']], ['甜口', ['酸辣', '甜口']], ['酸辣', ['甜口']], ['不限', []],
  ] as const) {
    fireEvent.click(tastes.getByRole('button', { name: taste }));
    expect(tastes.getAllByRole('button', { pressed: true }).map(button => button.textContent))
      .toEqual(tasteTags.length ? tasteTags : ['不限']);
    await waitFor(() => expect(fetchDishRecommendations).toHaveBeenLastCalledWith(
      { budget: 0, eta: 0, tasteTags }, 0, expect.objectContaining({ pageSize: 3 }),
    ));
  }
});

it('uses authoritative candidates in connected mode and retains them when removal fails', async () => {
  const requests: { url: string; method: string }[] = [];
  let added = false;
  const dish = { id: 'rice-2', name: '田园鸡肉饭', imageUrl: null, shop: { id: shops[0].id, name: '小满食堂', platformListings: [] }, offers: [], lowestComparableOfferId: null };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    requests.push({ url: String(url), method: init?.method ?? 'GET' });
    const groups = groupsReply(url); if (groups) return groups;
    if (init?.method === 'PUT') { added = true; return Response.json({ data: { groupId: GROUP.id, dishId: dish.id, dish } }); }
    if (init?.method === 'DELETE') return Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 });
    return Response.json({ data: String(url).endsWith('/session') ? { expiresAt: '2026-12-29T00:00:00.000Z' } : { items: added ? [{ groupId: GROUP.id, dishId: dish.id, dish }] : [], total: added ? 1 : 0, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  }));
  render(<DiscoveryPreview connectedCandidates />);
  fireEvent.click(await screen.findByRole('button', { name: '加入候选：田园鸡肉饭' }));
  fireEvent.click(await screen.findByRole('button', { name: '候选购物车，分组1，1道菜' }));
  const panel = within(screen.getByRole('complementary', { name: '候选购物车' }));
  fireEvent.click(panel.getByRole('button', { name: '移除田园鸡肉饭' }));
  expect(await screen.findByText('服务正忙，请稍后重试。')).toBeVisible();
  expect(panel.getByRole('heading', { name: '田园鸡肉饭' })).toBeVisible();
  expect(requests).toContainEqual({ url: `/api/v1/candidates/${encodeURIComponent(dish.id)}?groupId=${GROUP.id}`, method: 'PUT' });
  expect(requests.some(r => r.url.endsWith('/selections'))).toBe(false);
});

it('adds the exact home dish, then preserves it through the candidates navigation without creating an order', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  const dish = screen.getByRole('button', { name: '加入候选：田园鸡肉饭' });
  expect(dish.textContent).toBe('');
  fireEvent.click(dish);
  fireEvent.click(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' }));
  const panel = within(screen.getByRole('complementary', { name: '候选购物车' }));
  expect(panel.getByRole('heading', { name: '田园鸡肉饭' })).toBeVisible();
  expect(panel.queryByRole('heading', { name: '招牌鲜蔬炒饭' })).not.toBeInTheDocument();
  expect(panel.queryByRole('button', { name: /按价格|恢复加入顺序/ })).not.toBeInTheDocument();
  fireEvent.click(panel.getByRole('button', { name: '前往候选页' }));
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  expect(nav.getByRole('button', { name: '候选' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('已保留 1 道预览候选')).toBeVisible();
  fireEvent.click(nav.getByRole('button', { name: '首页' }));
  fireEvent.click(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' }));
  expect(within(screen.getByRole('complementary', { name: '候选购物车' })).getByRole('heading', { name: '田园鸡肉饭' })).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it('turns the add button into a Meituan-style stepper and removes the dish when the count drops below one', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '加入候选：田园鸡肉饭' }));
  const stepper = screen.getByRole('group', { name: '田园鸡肉饭的份数' });
  expect(stepper).toHaveTextContent('1');
  fireEvent.click(within(stepper).getByRole('button', { name: '增加一份：田园鸡肉饭' }));
  fireEvent.click(within(stepper).getByRole('button', { name: '增加一份：田园鸡肉饭' }));
  expect(stepper).toHaveTextContent('3');
  expect(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' }));
  const panel = within(screen.getByRole('complementary', { name: '候选购物车' }));
  expect(panel.getByRole('group', { name: '田园鸡肉饭的份数' })).toHaveTextContent('3');
  fireEvent.click(within(stepper).getByRole('button', { name: '减少一份：田园鸡肉饭' }));
  fireEvent.click(within(stepper).getByRole('button', { name: '减少一份：田园鸡肉饭' }));
  fireEvent.click(within(stepper).getByRole('button', { name: '移出候选：田园鸡肉饭' }));
  expect(screen.getByRole('button', { name: '加入候选：田园鸡肉饭' })).toBeVisible();
  expect(panel.getByRole('heading', { name: '本组暂无菜品' })).toBeVisible();
  expect(panel.getByText('点击菜品旁的“+”即可添加')).toBeVisible();
});

it('writes only the latest portion count when the stepper is tapped quickly', async () => {
  const patches: unknown[] = [];
  let quantity = 1;
  let release: () => void = () => undefined;
  const dish = { id: 'rice-2', name: '田园鸡肉饭', imageUrl: null, shop: { id: shops[0].id, name: '小满食堂', platformListings: [] }, offers: [], lowestComparableOfferId: null };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const groups = groupsReply(url); if (groups) return groups;
    if (init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)));
      await new Promise<void>(resolve => { release = resolve; });
      quantity = (patches.at(-1) as { quantity: number }).quantity;
      return Response.json({ data: { groupId: GROUP.id, dishId: dish.id, dish, quantity } });
    }
    return Response.json({ data: String(url).endsWith('/session') ? { expiresAt: '2026-12-29T00:00:00.000Z' } : { items: [{ groupId: GROUP.id, dishId: dish.id, dish, quantity }], total: 1, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  }));
  render(<DiscoveryPreview connectedCandidates />);
  const stepper = await screen.findByRole('group', { name: '田园鸡肉饭的份数' });
  const plus = within(stepper).getByRole('button', { name: '增加一份：田园鸡肉饭' });
  fireEvent.click(plus);
  await vi.waitFor(() => expect(patches).toHaveLength(1));
  fireEvent.click(plus);
  fireEvent.click(plus);
  expect(stepper).toHaveTextContent('4');
  release();
  await vi.waitFor(() => expect(patches).toHaveLength(2));
  release();
  expect(patches).toEqual([{ quantity: 2 }, { quantity: 4 }]);
  await vi.waitFor(() => expect(quantity).toBe(4));
  expect(stepper).toHaveTextContent('4');
});

it('hides help in shop details and restores it when navigating home', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  expect(screen.getByRole('button', { name: '打开帮我选' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '进入小满食堂' }));
  expect(screen.queryByRole('button', { name: '打开帮我选' })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: '小满食堂商家页面' })).toBeVisible();
  expect(screen.queryByRole('navigation', { name: '店内分类' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '候选购物车，分组1，0道菜' })).toBeVisible();
  fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '首页' }));
  expect(screen.queryByRole('region', { name: '小满食堂商家页面' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '打开帮我选' })).toBeVisible();
});

it('limits the home preview while keeping every dish accessible by menu category', async () => {
  const dishes = shops[0].dishes.map(dish => ({ ...dish, category: '主食' }));
  dishes.push({ ...dishes[0], id: 'tea', name: '红茶', sales: 1, category: '饮品' });
  vi.mocked(fetchDiscovery).mockResolvedValueOnce([{ ...shops[0], dishes }]);
  render(<DiscoveryPreview />);
  const shop = await screen.findByRole('button', { name: '进入小满食堂' });
  expect(screen.queryByRole('button', { name: '查看红茶' })).not.toBeInTheDocument();
  fireEvent.click(shop);
  const menu = screen.getByRole('region', { name: '店内菜单' });
  expect(within(menu).getAllByRole('article')).toHaveLength(4);
  const drinks = screen.getByRole('button', { name: '饮品' });
  fireEvent.click(drinks);
  expect(drinks).toHaveAttribute('aria-current', 'true');
  fireEvent.click(within(menu).getByRole('button', { name: '加入候选：红茶' }));
  expect(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' })).toBeVisible();
});

it('prioritizes a server-matched dish on the home card even when its name uses a synonym', async () => {
  const pizza = { ...shops[0].dishes[0], id: 'pizza', name: '芝士比萨', sales: 1 };
  vi.mocked(fetchDiscovery).mockResolvedValueOnce(shops).mockResolvedValueOnce([
    { ...shops[0], dishes: [...shops[0].dishes, pizza], matchedDishIds: [pizza.id], nameMatchedDishIds: [pizza.id] },
  ]);
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.change(screen.getByRole('textbox', { name: '搜索商家或菜品' }), { target: { value: '芝士披萨' } });
  const match = await screen.findByRole('button', { name: '查看芝士比萨' });
  expect(match).toBeVisible();
  expect(screen.getAllByRole('button', { name: /^查看/ })[0]).toBe(match);
  fireEvent.click(match);
  expect(within(screen.getByRole('region', { name: '店内菜单' })).getAllByRole('article')).toHaveLength(4);
});

it('uses the server search order on cards and in the store menu without duplicating dishes', async () => {
  const [dish, side] = shops[0].dishes;
  const popular = { ...dish, name: '牛油果三明治', category: '轻食沙拉' };
  const exact = { ...dish, id: 'salad', name: '沙拉', sales: 1 };
  const synonym = { ...dish, id: 'chicken-salad', name: '鸡肉色拉', sales: 500 };
  vi.mocked(fetchDiscovery).mockResolvedValueOnce(shops).mockResolvedValueOnce([
    { ...shops[0], dishes: [synonym, side, popular, exact], matchedDishIds: [exact.id, synonym.id, popular.id],
      nameMatchedDishIds: [exact.id, synonym.id], relatedDishLabels: { [popular.id]: '轻食沙拉' } },
  ]);
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.change(screen.getByRole('textbox', { name: '搜索商家或菜品' }), { target: { value: exact.name } });
  const match = await screen.findByRole('button', { name: `查看${exact.name}` });
  expect(screen.getAllByRole('button', { name: /^查看/ })).toEqual([
    match,
    screen.getByRole('button', { name: `查看${synonym.name}` }),
    screen.getByRole('button', { name: `查看${popular.name}` }),
  ]);
  fireEvent.click(screen.getByRole('button', { name: '进入小满食堂' }));
  const menu = within(screen.getByRole('region', { name: '店内菜单' }));
  const searchHeading = menu.getAllByRole('heading', { level: 2 })[0];
  expect(searchHeading).toHaveTextContent('刚刚搜过');
  expect(within(searchHeading).getByText(exact.name)).toBeVisible();
  expect(searchHeading.parentElement).toHaveTextContent(popular.name);
  expect(searchHeading.parentElement).not.toHaveTextContent('轻食沙拉');
  expect(menu.queryByRole('heading', { name: /相关菜品/ })).not.toBeInTheDocument();
  expect(menu.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual([
    exact.name, synonym.name, popular.name, side.name,
  ]);
});

it('previews category matches first and fills open slots by sales without repeating dishes', async () => {
  const restaurant = shops[0];
  const popular = { ...restaurant.dishes[0], name: '宫保鸡丁' };
  const side = { ...restaurant.dishes[1], name: '清炒时蔬' };
  const riceBowl = { ...restaurant.dishes[2], sales: 1 };
  const tea = { ...side, id: 'tea', name: '红茶', sales: 12 };
  vi.mocked(fetchDiscovery).mockResolvedValueOnce(shops).mockResolvedValueOnce([
    { ...restaurant, dishes: [tea, side, popular, riceBowl], matchedDishIds: [riceBowl.id] },
  ]);
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '米饭快餐' }));
  const bowl = await screen.findByRole('button', { name: `查看${riceBowl.name}` });
  expect(bowl).toBeVisible();
  expect(screen.getAllByRole('button', { name: /^查看/ })).toEqual([
    bowl,
    screen.getByRole('button', { name: '查看宫保鸡丁' }),
    screen.getByRole('button', { name: '查看清炒时蔬' }),
  ]);
  fireEvent.click(bowl);
  const menu = within(screen.getByRole('region', { name: '店内菜单' }));
  expect(menu.getAllByRole('article')).toHaveLength(4);
  expect(menu.queryByRole('heading', { name: /刚刚搜过/ })).not.toBeInTheDocument();
});

it('undoes the latest removal from the panel corner and puts the dish back where it was', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '加入候选：田园鸡肉饭' }));
  fireEvent.click(screen.getByRole('button', { name: '加入候选：招牌豚骨汤面' }));
  fireEvent.click(screen.getByRole('button', { name: '候选购物车，分组1，2道菜' }));
  const panel = within(screen.getByRole('complementary', { name: '候选购物车' }));
  const names = () => panel.getAllByRole('article').map(card => within(card).getByRole('heading').textContent);
  const before = names();
  expect(panel.getByRole('button', { name: '撤销' })).toBeDisabled();
  fireEvent.click(panel.getByRole('button', { name: `移除${before[0]}` }));
  expect(names()).toEqual([before[1]]);
  fireEvent.click(panel.getByRole('button', { name: `撤销移除${before[0]}` }));
  expect(names()).toEqual(before);
  expect(panel.getByRole('button', { name: '撤销' })).toBeDisabled();
});

it('clears all candidates, resets dish buttons and disables checkout while leaving the panel open', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '加入候选：田园鸡肉饭' }));
  fireEvent.click(screen.getByRole('button', { name: '加入候选：招牌豚骨汤面' }));
  fireEvent.click(screen.getByRole('button', { name: '候选购物车，分组1，2道菜' }));
  const panel = within(screen.getByRole('complementary', { name: '候选购物车' }));
  fireEvent.click(panel.getByRole('button', { name: '清空本组' }));
  // 先确认；取消就什么都不动。
  fireEvent.click(within(screen.getByRole('dialog', { name: '清空「分组1」？' })).getByRole('button', { name: '取消' }));
  expect(panel.getAllByRole('article')).toHaveLength(2);
  fireEvent.click(panel.getByRole('button', { name: '清空本组' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: '清空「分组1」？' })).getByRole('button', { name: '确认清空' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(panel.getByRole('heading', { name: '本组暂无菜品' })).toBeVisible();
  expect(panel.queryAllByRole('article')).toHaveLength(0);
  expect(panel.getByRole('button', { name: '清空本组' })).toBeDisabled();
  expect(panel.getByRole('button', { name: '撤销' })).toBeDisabled();
  expect(panel.getByRole('button', { name: '前往候选页' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '候选购物车，分组1，0道菜' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: '加入候选：田园鸡肉饭' })).toBeVisible();
  expect(screen.getByRole('button', { name: '加入候选：招牌豚骨汤面' })).toBeVisible();
  expect(screen.queryByRole('group', { name: /的份数$/ })).not.toBeInTheDocument();
  fireEvent.click(panel.getByRole('button', { name: '收起候选购物车' }));
  fireEvent.click(screen.getByRole('button', { name: '加入候选：田园鸡肉饭' }));
  expect(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' })).toBeVisible();
});

it('filters the new drinks category and allows returning from other categories with no results', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  const categories = within(screen.getByRole('group', { name: '商家分类' }));
  expect(categories.getAllByRole('button')[1]).toHaveAccessibleName('奶茶咖啡');
  fireEvent.click(categories.getByRole('button', { name: '奶茶咖啡' }));
  expect(await screen.findByRole('button', { name: '进入茶间咖啡' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '进入小满食堂' })).not.toBeInTheDocument();
  fireEvent.click(categories.getByRole('button', { name: '日韩料理' }));
  expect(await screen.findByRole('heading', { name: '暂无相关商家' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '查看全部商家' }));
  expect(await screen.findByRole('button', { name: '进入小满食堂' })).toBeVisible();
});

function setCustomLimit(panel: ReturnType<typeof within>, name: string, value: string) {
  const input = panel.getByRole('textbox', { name });
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

it('combines custom limits, validates the units and resets only the filter whose preset is selected', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  const drawer = within(screen.getByRole('dialog', { name: '帮我选' }));
  await drawer.findByRole('heading', { name: '推荐菜品' });
  const last = () => vi.mocked(fetchDishRecommendations).mock.calls.at(-1)?.[0];
  for (const name of ['15元', '25元', '40元', '10分钟', '20分钟', '30分钟']) {
    expect(drawer.getByRole('button', { name })).toBeVisible();
  }
  fireEvent.click(drawer.getByRole('button', { name: '25元' }));
  fireEvent.click(drawer.getByRole('button', { name: '30分钟' }));
  expect(last()).toMatchObject({ budget: 25, eta: 30 });
  const budget = drawer.getByRole('textbox', { name: '自定义预算（元）' });
  fireEvent.change(budget, { target: { value: '27.5' } });
  await waitFor(() => expect(last()).toMatchObject({ budget: 27.5, eta: 30 }));
  fireEvent.blur(budget);
  setCustomLimit(drawer, '自定义送达时间（分钟）', '35');
  expect(last()).toMatchObject({ budget: 27.5, eta: 35 });
  setCustomLimit(drawer, '自定义送达时间（分钟）', '1.5');
  expect(await screen.findByRole('alert')).toHaveTextContent('整数分钟');
  expect(last()).toMatchObject({ budget: 27.5, eta: 35 });
  fireEvent.click(drawer.getByRole('button', { name: '40元' }));
  expect(budget).toHaveValue('');
  expect(last()).toMatchObject({ budget: 40, eta: 35 });
  setCustomLimit(drawer, '自定义送达时间（分钟）', '');
  expect(last()).toMatchObject({ budget: 40, eta: 0 });
  await drawer.findByRole('heading', { name: '推荐菜品' });
});

it('updates recommendations immediately and pages through six eligible dishes without repeats', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  await screen.findByRole('heading', { name: '推荐菜品' });
  const dialog = within(screen.getByRole('dialog', { name: '帮我选' }));
  const results = within(dialog.getByRole('region', { name: '推荐结果' }));
  const names = () => results.getAllByRole('heading', { level: 4 }).map((node) => node.textContent);
  expect(names()).toHaveLength(3);
  setCustomLimit(dialog, '自定义预算（元）', '20');
  setCustomLimit(dialog, '自定义送达时间（分钟）', '25');
  await screen.findByText('第 1 / 2 批');
  expect(names()).toEqual(['招牌鲜蔬炒饭', '莓果酸奶杯', '田园水果沙拉']);
  expect(results.getByText('第 1 / 2 批')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: '换一批' }));
  await screen.findByText('第 2 / 2 批');
  expect(names()).toEqual(['经典拿铁', '茉莉鲜奶茶', '冰美式']);
  expect(results.getByText('第 2 / 2 批')).toBeVisible();
  expect(dialog.getByRole('button', { name: '换一批' })).toBeDisabled();
  expect(results.getByRole('status')).toHaveTextContent('已展示全部推荐菜品');
  fireEvent.click(dialog.getByRole('button', { name: '清淡' }));
  await screen.findByRole('heading', { name: '推荐菜品' });
  expect(names()).toEqual(['莓果酸奶杯', '田园水果沙拉', '茉莉鲜奶茶']);
  expect(results.getByText('第 1 / 1 批')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: '香辣' }));
  expect(await results.findAllByText('清淡')).toHaveLength(3);
  expect(names()).toEqual(['莓果酸奶杯', '田园水果沙拉', '茉莉鲜奶茶']);
  fireEvent.click(dialog.getByRole('button', { name: '清淡' }));
  await screen.findByRole('heading', { name: '暂无符合条件的菜品' });
  expect(results.queryAllByRole('article')).toHaveLength(0);
  expect(results.getByRole('heading', { name: '暂无符合条件的菜品' })).toBeVisible();
  expect(dialog.getByRole('button', { name: '换一批' })).toBeDisabled();
});

it('keeps a short final batch instead of repeating dishes to fill three slots', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  await screen.findByRole('heading', { name: '推荐菜品' });
  const dialog = within(screen.getByRole('dialog'));
  const results = within(dialog.getByRole('region', { name: '推荐结果' }));
  // Ten clear dishes cost at most 30: batches 3/3/3/1.
  fireEvent.click(dialog.getByRole('button', { name: '清淡' }));
  await screen.findByRole('heading', { name: '推荐菜品' });
  setCustomLimit(dialog, '自定义预算（元）', '30');
  await screen.findByRole('heading', { name: '推荐菜品' });
  const seen = new Set<string>();
  let lastSize = 0;
  do {
    const names = results.getAllByRole('heading', { level: 4 }).map((node) => node.textContent!);
    names.forEach((name) => { expect(seen.has(name)).toBe(false); seen.add(name); });
    lastSize = names.length;
    const button = dialog.getByRole('button', { name: '换一批' });
    if (button.hasAttribute('disabled')) break;
    fireEvent.click(button);
    await screen.findByRole('heading', { name: '推荐菜品' });
  } while (true);
  expect(seen.size).toBe(10);
  expect(lastSize).toBe(1);
});

it('uses the newly saved recommendation count and starts from the first batch again', async () => {
  await openConnectedHome(null);
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  const openDrawer = () => fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  const names = () => within(helpDrawer()!).getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent);
  const nextBatch = () => fireEvent.click(within(helpDrawer()!).getByRole('button', { name: '换一批' }));
  const ready = () => within(helpDrawer()!).findByRole('heading', { name: '推荐菜品' });
  openDrawer();
  await ready();
  expect(names()).toHaveLength(3);
  nextBatch();
  await ready();
  expect(fetchDishRecommendations).toHaveBeenLastCalledWith(expect.anything(), 3, expect.objectContaining({ pageSize: 3 }));

  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  fireEvent.click(await screen.findByRole('button', { name: '更多设置' }));
  fireEvent.click(screen.getByRole('button', { name: '增加推荐菜品数量' }));
  await waitFor(() => expect(screen.getByLabelText('当前推荐菜品数量')).toHaveTextContent('4'));
  fireEvent.click(nav.getByRole('button', { name: '首页' }));
  openDrawer();
  await ready();
  const firstBatch = names();
  expect(firstBatch).toHaveLength(4);
  expect(fetchDishRecommendations).toHaveBeenLastCalledWith(expect.anything(), 0, expect.objectContaining({ pageSize: 4 }));
  nextBatch();
  await ready();
  expect(names()).toHaveLength(4);
  expect(names().filter((name) => firstBatch.includes(name))).toEqual([]);
  expect(fetchDishRecommendations).toHaveBeenLastCalledWith(expect.anything(), 4, expect.objectContaining({ pageSize: 4 }));
});

it('opens sorting from its arrow, applies the option and dismisses on escape or outside click', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  const trigger = screen.getByRole('button', { name: '商家排序：综合推荐' });
  fireEvent.click(trigger.querySelector('svg:last-child')!);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(within(screen.getByRole('group', { name: '商家排序选项' })).getByRole('button', { name: '距离最近' }));
  const current = screen.getByRole('button', { name: '商家排序：距离最近' });
  await screen.findByRole('button', { name: '进入茶间咖啡' });
  expect(current).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('region', { name: '商家列表' }).querySelector('.merchant-identity')).toHaveAccessibleName('进入茶间咖啡');
  fireEvent.click(current);
  expect(within(screen.getByRole('group', { name: '商家排序选项' })).getByRole('button', { name: '距离最近' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(current, { key: 'Escape' });
  expect(current).toHaveFocus();
  expect(current).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(current);
  fireEvent.pointerDown(screen.getByRole('textbox', { name: '搜索商家或菜品' }));
  expect(screen.queryByRole('group', { name: '商家排序选项' })).not.toBeInTheDocument();
});

it('collapses the nonmodal drawer while preserving conditions, batch and selected dishes', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  const panel = screen.getByRole('dialog', { name: '帮我选' });
  expect(panel).toHaveAttribute('aria-modal', 'false');
  expect(panel).not.toHaveAttribute('inert');
  const drawer = within(panel);
  setCustomLimit(drawer, '自定义预算（元）', '20');
  setCustomLimit(drawer, '自定义送达时间（分钟）', '25');
  await screen.findByText('第 1 / 2 批');
  fireEvent.click(drawer.getByRole('button', { name: '换一批' }));
  await screen.findByText('第 2 / 2 批');
  fireEvent.click(drawer.getByRole('button', { name: '加入候选：经典拿铁' }));
  fireEvent.click(drawer.getByRole('button', { name: '收起' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(panel).toHaveAttribute('inert');
  expect(screen.getByRole('button', { name: '打开帮我选' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  expect(drawer.getByRole('textbox', { name: '自定义预算（元）' })).toHaveValue('20');
  expect(await drawer.findByText('第 2 / 2 批')).toBeVisible();
  expect(drawer.getByRole('group', { name: '经典拿铁的份数' })).toHaveTextContent('1');
  fireEvent.keyDown(panel, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '候选' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows an API failure without fake cards and can retry', async () => {
  vi.mocked(fetchDiscovery).mockRejectedValueOnce(new Error('offline'));
  render(<DiscoveryPreview />);
  expect(await screen.findByRole('heading', { name: '商家列表加载失败' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '进入小满食堂' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
  expect(await screen.findByRole('button', { name: '进入小满食堂' })).toBeVisible();
});

it('ignores an older recommendation response after the user changes conditions', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  await screen.findByRole('heading', { name: '推荐菜品' });
  let resolveOld!: (value: Awaited<ReturnType<typeof fetchDishRecommendations>>) => void;
  vi.mocked(fetchDishRecommendations).mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
  const drawer = within(screen.getByRole('dialog'));
  fireEvent.click(drawer.getByRole('button', { name: '15元' }));
  expect(drawer.queryAllByRole('article')).toHaveLength(0);
  fireEvent.click(drawer.getByRole('button', { name: '25元' }));
  await screen.findByRole('heading', { name: '推荐菜品' });
  const current = drawer.getAllByRole('article').map((node) => node.textContent);
  await act(async () => { resolveOld({ items: [{ shop: shops[0]!, dish: { ...shops[0]!.dishes[0]!, name: '过时结果' } }], offset: 0, pageSize: 3, total: 1 }); });
  expect(drawer.getAllByRole('article').map((node) => node.textContent)).toEqual(current);
  expect(drawer.queryByRole('heading', { name: '过时结果' })).not.toBeInTheDocument();
});

const reminder = () => screen.queryByRole('button', { name: '还没想好吃什么？点我试试！' });

it.each([300, 600, 900])('shows the reminder when the saved %i-second delay elapses', async (seconds) => {
  await openConnectedHome(seconds);
  await wait(seconds * 1000 - 1000);
  expect(reminder()).toBeNull();
  await wait(1000);
  expect(reminder()).toBeVisible();
  expect(helpDrawer()).toBeNull();
});

it('can remind again after leaving home and returning', async () => {
  await openConnectedHome(60);
  await wait(60_000);
  expect(reminder()).toBeVisible();
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(nav.getByRole('button', { name: '记录' }));
  fireEvent.click(nav.getByRole('button', { name: '首页' }));
  await wait(100);
  expect(reminder()).toBeNull();
  await wait(60_000);
  expect(reminder()).toBeVisible();
});

it('offers a quiet reminder, only opening the drawer after an explicit click', async () => {
  await openConnectedHome(20);
  const search = screen.getByRole('textbox', { name: '搜索商家或菜品' });
  search.focus();
  await wait(19_000);
  expect(helpDrawer()).not.toBeInTheDocument();
  expect(reminder()).toBeNull();
  await wait(1_000);
  expect(reminder()).toBeVisible();
  expect(search).toHaveFocus();
  expect(helpDrawer()).toBeNull();
  fireEvent.click(reminder()!);
  const panel = helpDrawer();
  expect(panel).toBeVisible();
  expect(reminder()).toBeNull();

  fireEvent.click(within(panel!).getByRole('button', { name: '收起' }));
  await wait(60_000);
  expect(helpDrawer()).not.toBeInTheDocument();
});

it('waits until shop details are closed before suggesting and never repeats a dismissed hint', async () => {
  await openConnectedHome(20);
  fireEvent.click(screen.getByRole('button', { name: '进入小满食堂' }));
  await wait(25_000);
  expect(reminder()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '返回首页' }));
  expect(reminder()).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭提醒' }));
  await wait(30_000);
  expect(reminder()).toBeNull();
  expect(helpDrawer()).toBeNull();
});

it('never opens automatically after the user opened the drawer by hand', async () => {
  await openConnectedHome(20);
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  fireEvent.click(within(helpDrawer()!).getByRole('button', { name: '收起' }));
  await wait(20_000);
  expect(reminder()).toBeNull();
  expect(helpDrawer()).not.toBeInTheDocument();
});

it('stays manual when automatic popup is off', async () => {
  await openConnectedHome(null);
  await wait(3_600_000);
  expect(reminder()).toBeNull();
  expect(helpDrawer()).not.toBeInTheDocument();
});

it('restarts the countdown and re-reads the setting after leaving the home tab', async () => {
  const fetch = await openConnectedHome(20);
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  await wait(15_000);
  fireEvent.click(nav.getByRole('button', { name: '记录' }));
  await wait(10_000);
  const settingsReads = fetch.mock.calls.filter(([url]) => String(url).endsWith('/me/settings')).length;
  fireEvent.click(nav.getByRole('button', { name: '首页' }));
  await waitFor(() => expect(fetch.mock.calls.filter(([url]) => String(url).endsWith('/me/settings')).length).toBeGreaterThan(settingsReads));
  await wait(15_000);
  expect(helpDrawer()).not.toBeInTheDocument();
  await wait(5_500);
  expect(reminder()).toBeVisible();
  await wait(8_100);
  expect(reminder()).toBeNull();
  expect(helpDrawer()).toBeNull();
});

async function openSwipeDrawer() {
  render(<DiscoveryPreview />);
  fireEvent.click(await screen.findByRole('button', { name: '打开帮我选' }));
  const drawer = screen.getByRole('dialog', { name: '帮我选' });
  Object.defineProperties(drawer, { offsetWidth: { value: 343 }, offsetHeight: { value: 758 } });
  return drawer;
}

it('folds back along the opening path, drops pointer focus and keeps the drawer inert while closing', async () => {
  render(<DiscoveryPreview />);
  const launcher = await screen.findByRole('button', { name: '打开帮我选' });
  const drawer = document.getElementById('recommend-drawer')!;
  const motion = { playState: 'finished', cancel: vi.fn(), onfinish: () => {} };
  const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => motion);
  Object.defineProperties(drawer, { animate: { value: animate }, offsetWidth: { value: 343 }, offsetHeight: { value: 758 } });
  fireEvent.click(launcher);
  expect(drawer).toHaveFocus();
  fireEvent.pointerDown(drawer, touch(150, 300));
  fireEvent.pointerMove(drawer, touch(137, 304));
  expect(launcher).not.toHaveFocus();
  expect(drawer).toHaveAttribute('inert');
  expect(drawer).toHaveAttribute('aria-hidden', 'true');
  expect(drawer).toHaveClass('is-closing');
  expect(animate).toHaveBeenNthCalledWith(2, animate.mock.calls[0]![0], expect.objectContaining({ direction: 'reverse' }));
  act(() => motion.onfinish());
  expect(drawer).not.toHaveClass('is-closing');
  fireEvent.click(launcher);
  fireEvent.keyDown(drawer, { key: 'Escape' });
  expect(launcher).toHaveFocus();
});

it('dismisses on a short diagonal swipe starting on a control, without waiting for release or activating the control', async () => {
  const drawer = await openSwipeDrawer();
  const filter = within(drawer).getByRole('button', { name: '15元' });
  fireEvent.pointerDown(filter, touch(280, 30));
  fireEvent.pointerMove(filter, touch(274, 39));
  fireEvent.pointerMove(filter, touch(270, 43));
  expect(helpDrawer()).toBeNull();
  fireEvent.pointerUp(filter, touch(270, 43));
  expect(fireEvent.touchEnd(filter)).toBe(false);
  fireEvent.click(filter, { detail: 1 });
  expect(screen.queryByRole('complementary', { name: '候选购物车' })).toBeNull();
});

it('opens the group bag on a short down-left swipe and folds on an up-right swipe without toggling twice', async () => {
  const drawer = await openSwipeDrawer();
  const bag = within(drawer).getByRole('button', { name: /查看候选/ });
  fireEvent.pointerDown(bag, touch(280, 30));
  fireEvent.pointerMove(bag, touch(269, 39));
  expect(helpDrawer()).toBeNull();
  fireEvent.pointerUp(bag, touch(269, 39));
  fireEvent.click(bag, { detail: 1 });
  const panel = screen.getByRole('complementary', { name: '候选购物车' });
  fireEvent.pointerDown(panel, touch(155, 320));
  fireEvent.pointerUp(panel, touch(164, 310));
  expect(panel).not.toBeInTheDocument();
});

it('reserves upward drags for unread dishes and horizontal drags for swipe actions', async () => {
  render(<DiscoveryPreview />);
  const bag = await screen.findByRole('button', { name: /^候选购物车，/ });
  fireEvent.pointerDown(bag, touch(320, 40));
  fireEvent.pointerUp(bag, touch(330, 30));
  fireEvent.click(bag, { detail: 1 });
  expect(bag).toHaveAttribute('aria-expanded', 'false');
  fireEvent.pointerDown(bag, touch(320, 40));
  fireEvent.pointerUp(bag, touch(320, 50));
  const panel = screen.getByRole('complementary', { name: '候选购物车' });
  const list = panel.querySelector('.candidate-scroll')!;
  Object.defineProperties(list, { clientHeight: { value: 120 }, scrollHeight: { value: 260 } });
  const swipe = (x: number, y: number) => {
    fireEvent.pointerDown(list, touch(180, 360));
    fireEvent.pointerMove(list, touch(x, y));
    fireEvent.pointerUp(list, touch(x, y));
  };
  swipe(180, 310);
  expect(panel).toBeVisible();
  list.scrollTop = 140;
  swipe(120, 350);
  expect(panel).toBeVisible();
  swipe(180, 351);
  expect(panel).not.toBeInTheDocument();
});

it('accepts a quick left flick starting just outside the drawer but not from the bottom navigation or far across the page', async () => {
  await openSwipeDrawer();
  const home = screen.getByRole('main', { name: '美食首页' });
  for (const point of [touch(300, 800), touch(800, 300)]) {
    fireEvent.pointerDown(home, point);
    fireEvent.pointerUp(home, { ...point, clientX: point.clientX - 100 });
    expect(helpDrawer()).toBeVisible();
  }
  fireEvent.pointerDown(home, touch(370, 300));
  fireEvent.pointerUp(home, touch(348, 295));
  expect(helpDrawer()).toBeNull();
});

it('preserves vertical scrolling, tap jitter, cancelled gestures and right swipes, then accepts a slow short left swipe', async () => {
  const drawer = await openSwipeDrawer();
  for (const point of [touch(195, 255), touch(196, 200), touch(246, 202)]) {
    fireEvent.pointerDown(drawer, touch(200, 200));
    fireEvent.pointerMove(drawer, point);
    fireEvent.pointerUp(drawer, point);
    expect(helpDrawer()).toBeVisible();
  }
  fireEvent.pointerDown(drawer, touch(200, 200));
  fireEvent.pointerCancel(drawer, touch(200, 200));
  fireEvent.pointerUp(drawer, touch(120, 200));
  expect(helpDrawer()).toBeVisible();
  fireEvent.pointerDown(drawer, { ...touch(42, 660), timeStamp: 1000 });
  fireEvent.pointerMove(drawer, { ...touch(24, 652), timeStamp: 1400 });
  expect(helpDrawer()).toBeNull();
});

it('adds to the current group, counts every group holding a dish the same way from any group, and keeps counts per group', async () => {
  render(<DiscoveryPreview />);
  await screen.findByRole('button', { name: '进入小满食堂' });
  fireEvent.click(screen.getByRole('button', { name: '加入候选：田园鸡肉饭' }));
  fireEvent.click(screen.getByRole('button', { name: '增加一份：田园鸡肉饭' }));
  fireEvent.click(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' }));
  const panel = within(screen.getByRole('complementary', { name: '候选购物车' }));
  fireEvent.click(panel.getByRole('button', { name: '新建分组' }));
  expect(panel.getByRole('button', { name: '分组2，0道菜' })).toHaveAttribute('aria-pressed', 'true');
  expect(panel.getByRole('heading', { name: '本组暂无菜品' })).toBeVisible();
  // 换到分组2以后，首页的按钮回到“+”，图上标着这道菜已在分组1。
  expect(screen.getAllByText('已在分组1')[0]).toBeVisible();
  fireEvent.click(screen.getAllByRole('button', { name: '加入候选：田园鸡肉饭' })[0]!);
  expect(screen.getByRole('button', { name: '候选购物车，分组2，1道菜' })).toBeVisible();
  expect(screen.getAllByRole('group', { name: '田园鸡肉饭的份数' })[0]).toHaveTextContent('1');
  // 两个分组里都有这道菜：在分组2和分组1看到的是同一个数，也不再出现单个分组名。
  expect(screen.getAllByText('已在2个分组')[0]).toBeVisible();
  fireEvent.click(panel.getByRole('button', { name: '分组1，1道菜' }));
  expect(screen.getAllByRole('group', { name: '田园鸡肉饭的份数' })[0]).toHaveTextContent('2');
  expect(screen.getAllByText('已在2个分组')[0]).toBeVisible();
  expect(screen.queryByText('已在分组1')).not.toBeInTheDocument();
  expect(screen.queryByText('已在分组2')).not.toBeInTheDocument();
  fireEvent.click(panel.getByRole('button', { name: '新建分组' }));
  expect(panel.getByRole('button', { name: '分组3，0道菜' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByText('已在2个分组')[0]).toBeVisible();
});

it('sends dishes to the group created from the drawer in connected mode', async () => {
  const requests: string[] = [];
  const groups = [GROUP];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const method = init?.method ?? 'GET';
    requests.push(`${method} ${String(url)}`);
    if (String(url).endsWith('/candidate-groups') && method === 'POST') { const created = { ...GROUP, id: 'group-2', name: '分组2', position: 1 }; groups.push(created); return Response.json({ data: created }, { status: 201 }); }
    if (String(url).includes('/candidate-groups')) return Response.json({ data: { items: groups, limit: 10 } });
    if (method === 'PUT') return Response.json({ data: {} });
    return Response.json({ data: String(url).endsWith('/session') ? { expiresAt: '2026-12-29T00:00:00.000Z' } : { items: [], total: 0, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  }));
  render(<DiscoveryPreview connectedCandidates />);
  fireEvent.click(await screen.findByRole('button', { name: '候选购物车，分组1，0道菜' }));
  fireEvent.click(within(screen.getByRole('complementary', { name: '候选购物车' })).getByRole('button', { name: '新建分组' }));
  await screen.findByRole('button', { name: '候选购物车，分组2，0道菜' });
  expect(localStorage.getItem('wte.candidateGroup')).toBe('group-2');
  fireEvent.click(screen.getAllByRole('button', { name: '加入候选：田园鸡肉饭' })[0]!);
  await waitFor(() => expect(requests).toContain('PUT /api/v1/candidates/rice-2?groupId=group-2'));
});

const touch = (x: number, y: number) => ({ pointerId: 2, pointerType: 'touch', button: 0, clientX: x, clientY: y });

it('opens immediately on a light inward swipe while the finger is still down', async () => {
  render(<DiscoveryPreview />);
  const fab = await screen.findByRole('button', { name: '打开帮我选' });
  fireEvent.pointerDown(fab, touch(50, 700));
  fireEvent.pointerMove(fab, touch(54, 695));
  expect(helpDrawer()).toBeVisible();
  fireEvent.pointerUp(fab, touch(54, 695));
  expect(fireEvent.touchEnd(fab)).toBe(false);
  fireEvent.click(fab, { detail: 1 });
  expect(helpDrawer()).toBeVisible();
});

it('stays open after pointer cancellation and handles a quick flick with no move event', async () => {
  render(<DiscoveryPreview />);
  const fab = await screen.findByRole('button', { name: '打开帮我选' });
  fireEvent.pointerDown(fab, touch(50, 700));
  fireEvent.pointerMove(fab, touch(56, 700));
  fireEvent.pointerCancel(fab);
  expect(helpDrawer()).toBeVisible();
  fireEvent.click(within(helpDrawer()!).getByRole('button', { name: '收起' }));
  fireEvent.pointerDown(fab, touch(50, 700));
  fireEvent.pointerUp(fab, touch(50, 692));
  expect(helpDrawer()).toBeVisible();
});

it('ignores outward motion and cancelled touches but still allows a normal click', async () => {
  render(<DiscoveryPreview />);
  const fab = await screen.findByRole('button', { name: '打开帮我选' });
  fireEvent.pointerDown(fab, touch(50, 700));
  fireEvent.pointerMove(fab, touch(51, 698));
  fireEvent.pointerCancel(fab);
  fireEvent.pointerDown(fab, touch(50, 700));
  fireEvent.pointerMove(fab, touch(40, 780));
  fireEvent.pointerUp(fab, touch(40, 780));
  fireEvent.click(fab, { detail: 1 });
  expect(helpDrawer()).toBeNull();
  fireEvent.pointerDown(fab, touch(50, 700));
  fireEvent.pointerUp(fab, touch(51, 698));
  expect(fireEvent.touchEnd(fab)).toBe(true);
  fireEvent.click(fab, { detail: 1 });
  expect(helpDrawer()).toBeVisible();
});

it('shows a single × for the active home tab, asks before deleting and resets an empty last group', async () => {
  render(<DiscoveryPreview />);
  fireEvent.click(await screen.findByRole('button', { name: '加入候选：田园鸡肉饭' }));
  fireEvent.click(screen.getByRole('button', { name: '候选购物车，分组1，1道菜' }));
  const panel = within(screen.getByRole('complementary', { name: '候选购物车' }));
  fireEvent.click(panel.getByRole('button', { name: '新建分组' }));
  expect(panel.getAllByRole('button', { name: /删除分组/ })).toHaveLength(1);
  fireEvent.click(panel.getByRole('button', { name: '分组1，1道菜' }));
  const close = panel.getByRole('button', { name: '删除分组「分组1」' });
  expect(close.textContent).toBe('');
  fireEvent.click(close);
  fireEvent.click(within(screen.getByRole('dialog', { name: '删除「分组1」？' })).getByRole('button', { name: '取消' }));
  expect(panel.getByRole('button', { name: '分组1，1道菜' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(close);
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  expect(panel.queryByRole('button', { name: /分组1/ })).toBeNull();
  expect(panel.getByRole('button', { name: '分组2，0道菜' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(panel.getByRole('button', { name: '删除分组「分组2」' }));
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  expect(panel.getByRole('button', { name: '分组1，0道菜' })).toHaveAttribute('aria-pressed', 'true');
});

it('deletes only the confirmed group from home and stores the remaining selection', async () => {
  const deleted: string[] = [];
  const groups = [GROUP, { ...GROUP, id: 'group-2', name: '晚餐', position: 1 }];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (init?.method === 'DELETE') {
      deleted.push(String(url)); groups.pop();
      return new Response(null, { status: 204 });
    }
    if (String(url).endsWith('/candidate-groups')) return Response.json({ data: { items: groups, limit: 10 } });
    if (String(url).endsWith('/me/settings')) return Response.json({ data: defaultSettings });
    if (String(url).endsWith('/session')) return Response.json({ data: { expiresAt: '2026-12-29T00:00:00.000Z' } });
    return Response.json({ data: { items: [], total: 0 } });
  }));
  render(<DiscoveryPreview connectedCandidates />);
  fireEvent.click(await screen.findByRole('button', { name: '候选购物车，分组1，0道菜' }));
  fireEvent.click(screen.getByRole('button', { name: '晚餐，0道菜' }));
  fireEvent.click(screen.getByRole('button', { name: '删除分组「晚餐」' }));
  expect(deleted).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '分组1，0道菜' })).toHaveAttribute('aria-pressed', 'true'));
  expect(deleted).toEqual(['/api/v1/candidate-groups/group-2']);
  expect(localStorage.getItem('wte.candidateGroup')).toBe(GROUP.id);
});

it('shows the matched preferences alongside a discovery instead of hiding it when multiple tastes are selected', async () => {
  render(<DiscoveryPreview />);
  fireEvent.click(await screen.findByRole('button', { name: '打开帮我选' }));
  const drawer = within(screen.getByRole('dialog', { name: '帮我选' }));
  await drawer.findByRole('heading', { name: '推荐菜品' });
  const shop = shops[0]!;
  const tags = ['芝士', '牛肉'];
  vi.mocked(fetchDishRecommendations).mockResolvedValueOnce({ items: [
    { shop, dish: shop.dishes[0]!, matchedTasteTags: tags },
    { shop, dish: shop.dishes[1]!, matchedTasteTags: ['牛肉'], novelty: 'HIGH_RATED_PICK' },
    { shop, dish: shop.dishes[2]!, matchedTasteTags: ['芝士'] },
  ], total: 16, offset: 0, pageSize: 3 });
  fireEvent.click(drawer.getByRole('button', { name: '自定义' }));
  fireEvent.change(drawer.getByRole('textbox', { name: '自定义饮食偏好' }), { target: { value: tags.join('、') } });
  fireEvent.click(drawer.getByRole('button', { name: '确定' }));
  const results = within(drawer.getByRole('region', { name: '推荐结果' }));
  await results.findByText('第 1 / 6 批');
  const cards = results.getAllByRole('article');
  expect(within(cards[0]!).getByText('全部匹配')).toBeVisible();
  expect(within(cards[1]!).getByText('牛肉')).toBeVisible();
  expect(within(cards[1]!).getByText('高分尝新')).toBeVisible();
  expect(within(cards[2]!).getByText('芝士')).toBeVisible();
  expect(drawer.getByRole('button', { name: '换一批' })).toBeEnabled();
});

it('uses saved and learned filters without changing settings, and clears them after revocation', async () => {
  let consent = true;
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    expect(init?.method).not.toBe('PATCH');
    const path = String(url);
    const groups = groupsReply(url); if (groups) return groups;
    if (path.endsWith('/session')) return Response.json({ data: { expiresAt: '2099-01-01T00:00:00Z' } });
    if (path.endsWith('/me/settings')) return Response.json({ data: { ...defaultSettings,
      preferences: { tasteWeights: { 芝士: 80, 清淡: 30 } }, consents: { taste: consent, history: consent, healthGoal: false },
      derived: { historyRecordCount: 3, historyDeltas: {}, effectiveWeights: {}, suggestions: ['海鲜', '芝士'] } } });
    return Response.json({ data: { items: [], total: 0, capabilities: {} } });
  });
  vi.stubGlobal('fetch', fetch);
  render(<DiscoveryPreview connectedCandidates />);
  fireEvent.click(await screen.findByRole('button', { name: '打开帮我选' }));
  const custom = () => screen.getByRole('button', { name: '自定义' });
  await screen.findByRole('heading', { name: '推荐菜品' });
  fireEvent.click(screen.getByRole('button', { name: '换一批' }));
  await waitFor(() => expect(fetchDishRecommendations).toHaveBeenLastCalledWith(expect.anything(), 3, expect.anything()));
  fireEvent.click(custom());
  const choices = within(await screen.findByRole('group', { name: '已有偏好' }));
  expect(choices.getAllByRole('button').map(option => option.textContent)).toEqual(['芝士', '海鲜']);
  const lastFilters = (tags: string[]) => waitFor(() => expect(fetchDishRecommendations).toHaveBeenLastCalledWith(
    { budget: 0, eta: 0, tasteTags: tags }, 0, expect.anything()));
  // Preview the actual mixed-input sequence before confirming. Cancel must restore page two.
  fireEvent.click(choices.getByRole('button', { name: '芝士' }));
  fireEvent.click(choices.getByRole('button', { name: '海鲜' }));
  fireEvent.change(screen.getByRole('textbox', { name: '自定义饮食偏好' }), { target: { value: '牛肉' } });
  await lastFilters(['芝士', '海鲜', '牛肉']);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(fetchDishRecommendations).toHaveBeenLastCalledWith(
    { budget: 0, eta: 0, tasteTags: [] }, 3, expect.anything()));
  fireEvent.click(custom());
  const reopened = within(screen.getByRole('group', { name: '已有偏好' }));
  const calls = vi.mocked(fetchDishRecommendations).mock.calls.length;
  const seafood = reopened.getByRole('button', { name: '海鲜' });
  fireEvent.pointerDown(seafood, { clientX: 120, clientY: 220, pointerId: 1 });
  fireEvent.pointerMove(seafood, { clientX: 111, clientY: 221, pointerId: 1 });
  fireEvent.pointerUp(seafood, { clientX: 111, clientY: 221, pointerId: 1 });
  fireEvent.click(seafood);
  fireEvent.click(reopened.getByRole('button', { name: '芝士' }));
  expect(fetchDishRecommendations).toHaveBeenCalledTimes(calls);
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  await lastFilters(['海鲜', '芝士']);
  expect(custom()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '清除偏好筛选：海鲜' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '清除偏好筛选：芝士' }));
  await lastFilters(['海鲜']);
  fireEvent.click(screen.getByRole('button', { name: '清淡' }));
  await lastFilters(['海鲜', '清淡']);
  fireEvent.click(screen.getByRole('button', { name: '收起' }));
  consent = false;
  fireEvent.click(screen.getByRole('button', { name: '个性化' }));
  fireEvent.click(screen.getByRole('button', { name: '首页' }));
  fireEvent.click(await screen.findByRole('button', { name: '打开帮我选' }));
  await lastFilters(['清淡']);
  expect(custom()).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(custom());
  expect(screen.queryByRole('group', { name: '已有偏好' })).toBeNull();
  const input = screen.getByRole('textbox', { name: '自定义饮食偏好' });
  fireEvent.change(input, { target: { value: '  番茄 ' } });
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  await lastFilters(['清淡', '番茄']);
  fireEvent.click(screen.getByRole('button', { name: '家常' }));
  await lastFilters(['清淡', '番茄', '家常']);
  fireEvent.click(screen.getByRole('button', { name: '清淡' }));
  await lastFilters(['番茄', '家常']);
  fireEvent.click(within(screen.getByRole('group', { name: '偏好' })).getByRole('button', { name: '不限' }));
  await lastFilters([]);
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
});

it('keeps reasons compact on home and in the drawer, including long custom tastes', async () => {
  const shop = { ...shops[0]!, reason: { kind: 'TASTE' as const, tag: '海鲜' } };
  vi.mocked(fetchDiscovery).mockResolvedValueOnce([shop]);
  vi.mocked(fetchDishRecommendations).mockResolvedValueOnce({ items: [
    { shop, dish: shop.dishes[0]!, reason: { kind: 'FREQUENT' } },
    { shop, dish: shop.dishes[1]!, reason: { kind: 'TASTE', tag: '香香脆脆的煎饺' } },
  ], total: 2, offset: 0, pageSize: 3 });
  render(<DiscoveryPreview />);
  expect(await screen.findByText('偏好·海鲜')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '打开帮我选' }));
  expect(await screen.findByText('常点')).toBeVisible();
  expect(screen.getByText('偏好推荐')).toHaveAttribute('title', '根据香香脆脆的煎饺偏好推荐');
});

it('distinguishes a failed settings request from empty preferences and retries without losing input', async () => {
  let finishRetry!: (response: Response) => void;
  const retry = new Promise<Response>(resolve => { finishRetry = resolve; });
  let attempts = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
    const groups = groupsReply(url); if (groups) return groups;
    const path = String(url);
    if (path.endsWith('/session')) return Response.json({ data: { expiresAt: '2099-01-01T00:00:00.000Z' } });
    if (path.endsWith('/me/settings')) return ++attempts === 1
      ? Response.json({ error: { code: 'INTERNAL_ERROR' } }, { status: 500 }) : retry;
    return Response.json({ data: { items: [], total: 0, capabilities: {} } });
  }));
  render(<DiscoveryPreview connectedCandidates />);
  fireEvent.click(await screen.findByRole('button', { name: '打开帮我选' }));
  const tastes = within(screen.getByRole('group', { name: '偏好' }));
  fireEvent.click(tastes.getByRole('button', { name: '自定义' }));
  await tastes.findByText('偏好加载失败');
  const input = tastes.getByRole('textbox');
  fireEvent.change(input, { target: { value: '牛肉' } });
  fireEvent.click(tastes.getByRole('button', { name: '重试' }));
  await tastes.findByText('正在加载偏好…');
  finishRetry(Response.json({ data: { ...defaultSettings,
    preferences: { tasteWeights: { 芝士: 75, 海鲜: 50, 麻辣: 65, 清淡: 70 } },
    consents: { taste: true, history: false, healthGoal: false } } }));
  const options = within(await tastes.findByRole('group', { name: '已有偏好' }));
  expect(options.getAllByRole('button').map(button => button.textContent)).toEqual(['芝士', '海鲜', '麻辣']);
  expect(tastes.queryByRole('status')).toBeNull();
  expect(tastes.getByRole('textbox')).toHaveValue('牛肉');
  expect(attempts).toBe(2);
});

it('retains the same cards while returning home, but hides old recommendation reasons and search results', async () => {
  const first = { ...shops[0]!, reason: { kind: 'TASTE' as const, tag: '芝士' } };
  vi.mocked(fetchDiscovery).mockResolvedValueOnce([first]);
  await openConnectedHome(null);
  const card = screen.getByRole('button', { name: '进入小满食堂' });
  const initialSeed = vi.mocked(fetchDiscovery).mock.lastCall?.[0].homeSeed;
  expect(initialSeed).toEqual(expect.any(Number));
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  await wait(60);
  let reload!: (rows: typeof shops) => void;
  vi.mocked(fetchDiscovery).mockImplementationOnce(() => new Promise(resolve => { reload = resolve; }));
  fireEvent.click(nav.getByRole('button', { name: '首页' }));
  await wait(20);
  expect(vi.mocked(fetchDiscovery).mock.lastCall?.[0].homeSeed).toBe(initialSeed);
  expect(screen.getByRole('button', { name: '进入小满食堂' })).toBe(card);
  expect(screen.queryByText('正在加载商家…')).toBeNull();
  expect(document.querySelector('.merchant-card .reason-tag')).toBeNull();
  await act(async () => { reload(shops); });
  expect(document.querySelectorAll('.merchant-card')).toHaveLength(shops.length);
  vi.mocked(fetchDiscovery).mockImplementationOnce(() => new Promise(() => {}));
  fireEvent.change(screen.getByRole('textbox', { name: '搜索商家或菜品' }), { target: { value: '披萨' } });
  expect(screen.queryByRole('button', { name: '进入小满食堂' })).toBeNull();
  expect(screen.getByText('正在加载商家…')).toBeVisible();
});

function pull(target: HTMLElement, dy: number, dx = 0, end: 'release' | 'cancel' = 'release') {
  fireEvent.touchStart(target, { touches: [{ clientX: 115, clientY: 120 }] });
  fireEvent.touchMove(target, { touches: [{ clientX: 115 + dx, clientY: 120 + dy }] });
  if (end === 'cancel') fireEvent.touchCancel(target);
  else fireEvent.touchEnd(target, { touches: [] });
}

it('refreshes only the home list on release, retaining cards, filters and a single in-flight request', async () => {
  render(<DiscoveryPreview />);
  const list = await screen.findByRole('region', { name: '商家列表' });
  await screen.findByRole('button', { name: '进入小满食堂' });
  const api = vi.mocked(fetchDiscovery);
  const before = api.mock.calls.length;
  const firstSeed = api.mock.lastCall![0].homeSeed;
  let finish!: (items: typeof shops) => void;
  api.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.touchStart(list, { touches: [{ clientX: 115, clientY: 120 }] });
  fireEvent.touchMove(list, { touches: [{ clientX: 115, clientY: 232 }] });
  expect(screen.getByText('松开刷新')).toBeVisible();
  expect(api).toHaveBeenCalledTimes(before);
  fireEvent.touchEnd(list, { touches: [] });
  expect(screen.getByText('正在刷新…')).toBeVisible();
  expect(screen.getByRole('button', { name: '进入小满食堂' })).toBeVisible();
  pull(list, 100);
  expect(api).toHaveBeenCalledTimes(before + 1);
  expect(api.mock.lastCall![0].homeSeed).not.toBe(firstSeed);
  await act(async () => finish([shops[0]!]));
  expect(screen.queryByText('正在刷新…')).toBeNull();
  expect(within(list).getAllByRole('article')).toHaveLength(1);
  const input = screen.getByRole('textbox', { name: '搜索商家或菜品' });
  fireEvent.change(input, { target: { value: '小满' } });
  await screen.findByRole('button', { name: '进入小满食堂' });
  pull(list, 96);
  await waitFor(() => expect(screen.queryByText('正在刷新…')).toBeNull());
  expect(api.mock.lastCall![0].query).toBe('小满');
  expect(api).toHaveBeenCalledTimes(before + 3);
});

it('leaves scroll, horizontal swipes, short pulls, multitouch and cancelled gestures alone', async () => {
  const { unmount } = render(<DiscoveryPreview />);
  const card = await screen.findByRole('button', { name: '进入小满食堂' });
  const before = vi.mocked(fetchDiscovery).mock.calls.length;
  expect(document.documentElement).toHaveClass('home-pull-enabled');
  pull(card, -100);
  pull(card, 25);
  pull(card, 76, 135);
  pull(card, 105, 0, 'cancel');
  pull(screen.getByRole('textbox', { name: '搜索商家或菜品' }), 100);
  const touch = { clientX: 80, clientY: 150 };
  fireEvent.touchStart(card, { touches: [touch] });
  fireEvent.touchMove(card, { touches: [{ ...touch, clientY: 245 }, touch] });
  fireEvent.touchEnd(card, { touches: [] });
  fireEvent.touchStart(card, { touches: [touch] });
  fireEvent.touchMove(card, { touches: [{ ...touch, clientY: 258 }] });
  fireEvent.touchMove(card, { touches: [{ ...touch, clientY: 182 }] });
  fireEvent.touchEnd(card, { touches: [] });
  fireEvent.touchStart(card, { touches: [touch] });
  fireEvent.touchMove(card, { touches: [{ ...touch, clientY: 258 }] });
  fireEvent(document, new Event('visibilitychange'));
  fireEvent.touchEnd(card, { touches: [] });
  const scroll = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(120);
  pull(card, 140);
  scroll.mockRestore();
  expect(fetchDiscovery).toHaveBeenCalledTimes(before);
  expect(document.querySelector('.home-pull')).toBeNull();
  fireEvent.click(card);
  expect(document.documentElement).not.toHaveClass('home-pull-enabled');
  unmount();
  expect(document.documentElement).not.toHaveClass('home-pull-enabled');
});

it('aborts a stalled pull, keeps the old list, and ignores the late result after a successful retry', async () => {
  render(<DiscoveryPreview />);
  const card = await screen.findByRole('button', { name: '进入小满食堂' });
  vi.useFakeTimers();
  const api = vi.mocked(fetchDiscovery);
  let finishLate!: (items: typeof shops) => void;
  api.mockImplementationOnce(() => new Promise(resolve => { finishLate = resolve; }));
  pull(card, 110);
  const signal = api.mock.lastCall![1];
  expect(signal?.aborted).toBe(false);
  await wait(8_000);
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByText('正在刷新…')).toBeNull();
  expect(screen.getByRole('button', { name: '进入小满食堂' })).toBe(card);
  api.mockResolvedValueOnce([shops[0]!]);
  fireEvent.click(screen.getByRole('button', { name: '刷新失败，重试' }));
  await wait(20);
  expect(screen.queryByRole('button', { name: '刷新失败，重试' })).toBeNull();
  await act(async () => finishLate([]));
  expect(screen.getByRole('button', { name: '进入小满食堂' })).toBeVisible();
});

it('makes a stalled first load retryable and does not restore cards from an unrelated search', async () => {
  vi.useFakeTimers();
  const api = vi.mocked(fetchDiscovery);
  api.mockImplementationOnce(() => new Promise(() => {}));
  render(<DiscoveryPreview />);
  await wait(8_000);
  expect(screen.getByText('加载超时，请重试。')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
  await wait(20);
  const card = screen.getByRole('button', { name: '进入小满食堂' });
  api.mockImplementationOnce(() => new Promise(() => {}));
  pull(card, 90);
  const old = api.mock.lastCall![1];
  api.mockRejectedValueOnce(new Error('offline'));
  fireEvent.change(screen.getByRole('textbox', { name: '搜索商家或菜品' }), { target: { value: '牛肉' } });
  await wait(8_200);
  expect(old?.aborted).toBe(true);
  expect(screen.queryByRole('button', { name: '进入小满食堂' })).toBeNull();
  expect(screen.getByText('商家列表加载失败')).toBeVisible();
  expect(screen.queryByText('正在刷新…')).toBeNull();
});
