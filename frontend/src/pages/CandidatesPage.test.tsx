import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CandidatesPage } from './CandidatesPage';
import { offerMarks, type ShopOffer } from './groupPlan';
import { defaultSettings } from '../test/settingsFixture';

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
    if (url.endsWith('/selections') && method === 'POST') return Response.json({ data: body }, { status: 201 });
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

const marksOf = (name: string) => [...screen.getByRole('article', { name }).querySelectorAll('.b-mark')].map(mark => mark.textContent);
const offerNames = () => within(screen.getByRole('list', { name: '可选店铺' })).getAllByRole('article').map(card => card.getAttribute('aria-label'));

it('lists every shop on every platform as its own order, filters by platform and sorts by delivery time or price', async () => {
  server({ items: [{ groupId: 'g1', dish: rice, quantity: 2 }, { groupId: 'g1', dish: soup }, { groupId: 'g1', dish: noodle }] });
  render(<CandidatesPage onHome={() => {}} />);
  await screen.findByRole('list', { name: '可选店铺' });
  // 默认不限平台、按送达时间：面面俱到 20 分钟，谷香小馆饿了么 25 分钟、美团 30 分钟。
  expect(offerNames()).toEqual(['面面俱到（饿了么）', '谷香小馆（饿了么）', '谷香小馆（美团）']);
  // 谷香小馆：美团 (2300-300)×2 + (800-300) + 300 = 4800；饿了么 (2500-300)×2 + (700-300) + 300 = 5100。配送费一家店只算一次。
  const meituan = within(screen.getByRole('article', { name: '谷香小馆（美团）' }));
  expect(meituan.getByText('¥48.00')).toBeVisible();
  expect(meituan.getByText('30分钟 · 鸡腿饭×2、紫菜汤')).toBeVisible();
  expect(within(screen.getByRole('article', { name: '谷香小馆（饿了么）' })).getByText('¥51.00')).toBeVisible();
  expect(within(screen.getByRole('article', { name: '面面俱到（饿了么）' })).getByText('¥18.00')).toBeVisible();
  // 面面俱到又快又便宜，两个标记都在它身上。
  expect(marksOf('面面俱到（饿了么）')).toEqual(['最快', '最便宜']);
  expect(marksOf('谷香小馆（饿了么）')).toEqual([]);
  expect(marksOf('谷香小馆（美团）')).toEqual([]);

  fireEvent.click(within(screen.getByRole('group', { name: '排序' })).getByRole('button', { name: '价格' }));
  expect(offerNames()).toEqual(['面面俱到（饿了么）', '谷香小馆（美团）', '谷香小馆（饿了么）']);
  fireEvent.click(within(screen.getByRole('group', { name: '平台' })).getByRole('button', { name: '美团' }));
  expect(offerNames()).toEqual(['谷香小馆（美团）']);
  expect(marksOf('谷香小馆（美团）')).toEqual([]);
  fireEvent.click(within(screen.getByRole('group', { name: '平台' })).getByRole('button', { name: '饿了么' }));
  expect(offerNames()).toEqual(['面面俱到（饿了么）', '谷香小馆（饿了么）']);
  // 菜在下面按店列出，份数照样能改。
  expect(within(screen.getByRole('region', { name: '本组菜品' })).getByRole('group', { name: '鸡腿饭的份数' })).toHaveTextContent('2');
});

it('marks the fastest and the cheapest on different offers when they differ', async () => {
  // 只有谷香小馆：美团 30 分钟 ¥23.00，饿了么 25 分钟 ¥25.00。
  server({ items: [{ groupId: 'g1', dish: rice }] });
  render(<CandidatesPage onHome={() => {}} />);
  await screen.findByRole('list', { name: '可选店铺' });
  expect(marksOf('谷香小馆（饿了么）')).toEqual(['最快']);
  expect(marksOf('谷香小馆（美团）')).toEqual(['最便宜']);
});

it('marks every offer tied for the lowest value and nothing when all are equal', () => {
  const base = { shop: guxiang, items: [], selectable: true } as unknown as ShopOffer;
  const make = (key: string, etaMinutes: number | null, totalCents: number | null, selectable = true) =>
    ({ ...base, key, etaMinutes, totalCents, selectable, listing: guxiang.platformListings[0] }) as ShopOffer;
  const tied = offerMarks([make('a', 20, 1000), make('b', 20, 1200), make('c', 30, 1000), make('d', 10, 100, false)]);
  expect(Object.fromEntries(tied)).toEqual({ a: ['最快', '最便宜'], b: ['最快'], c: ['最便宜'] });
  expect(offerMarks([make('a', 20, 1000), make('b', 20, 1000)]).size).toBe(0);
  expect(offerMarks([make('a', null, null), make('b', 20, 1000)])).toEqual(new Map([['b', ['最快', '最便宜']]]));
});

it('records the chosen shop and platform right away without a notice, and reuses the request ID on retry', async () => {
  let failures = 1;
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice }, { groupId: 'g1', dish: noodle }],
    fail: (method, url) => method === 'POST' && url.endsWith('/selections') && failures-- > 0 ? Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 }) : undefined });
  render(<CandidatesPage onHome={() => {}} />);
  const card = () => within(screen.getByRole('article', { name: '谷香小馆（美团）' }));
  await screen.findByRole('article', { name: '谷香小馆（美团）' });
  fireEvent.click(card().getByRole('button', { name: '选定' }));
  expect(await screen.findByText('服务正忙，请稍后重试。')).toBeVisible();
  fireEvent.click(card().getByRole('button', { name: '选定' }));
  await waitFor(() => expect(card().getByRole('button', { name: '已选定' })).toBeDisabled());
  expect(screen.queryByText(/已记录/)).not.toBeInTheDocument();
  const posts = calls.filter(call => call.method === 'POST' && call.url.endsWith('/selections'));
  expect(posts).toHaveLength(2);
  expect(posts[0]!.body).toEqual(posts[1]!.body);
  expect(posts[0]!.body).toEqual({ requestId: expect.any(String), shopId: 'shop-1', shopListingId: 'shop-1-m', dishIds: ['dish-1'] });
  // 选定后这组还在，别的店、别的平台照样能选。
  expect(screen.getByRole('heading', { name: '鸡腿饭' })).toBeVisible();
  expect(within(screen.getByRole('article', { name: '谷香小馆（饿了么）' })).getByRole('button', { name: '选定' })).toBeEnabled();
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
  expect(within(screen.getByRole('article', { name: '谷香小馆（美团）' })).getByText('¥8.00')).toBeVisible();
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
  expect(screen.getByRole('button', { name: '随机选一组' })).toBeVisible();
  fireEvent.click(tabs.getByRole('button', { name: '新建分组' }));
  await waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith('g3'));
  expect(await screen.findByText('本组暂无菜品')).toBeVisible();
  expect(screen.getByText('点击菜品旁的“+”即可添加')).toBeVisible();
  expect(screen.getByRole('button', { name: '前往首页' })).toBeEnabled();
  expect(screen.queryByRole('list', { name: '可选店铺' })).not.toBeInTheDocument();
});

it('keeps a dish whose removal failed, and renames and deletes the group from 管理', async () => {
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

  fireEvent.click(screen.getByRole('button', { name: '管理' }));
  fireEvent.change(screen.getByRole('textbox', { name: '分组名称' }), { target: { value: ' 宵夜 ' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('button', { name: '宵夜，0道菜' })).toBeVisible();
  expect(await screen.findByText('保存成功')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '删除本组' }));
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
  fireEvent.click(screen.getByRole('button', { name: '管理' }));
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

it('moves the selected group in management without renaming, losing its dishes or leaving the tab', async () => {
  const { calls } = server({ groups: [
    { id: 'g1', name: '午餐', position: 0, shops: [] }, { id: 'g2', name: '晚餐', position: 2, shops: [] },
  ], items: [{ groupId: 'g2', dish: rice }] });
  render(<CandidatesPage onHome={vi.fn()} groupId="g2" />);
  const button = (name: string) => screen.getByRole('button', { name });
  await screen.findByRole('button', { name: '晚餐，1道菜' });
  fireEvent.click(button('管理'));
  expect(button('后移')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('分组名称'), { target: { value: '晚饭' } });
  fireEvent.click(button('前移'));
  await waitFor(() => expect(button('后移')).toBeEnabled());
  expect(calls.find(call => call.method === 'PUT')?.body).toEqual({ groupIds: ['g2', 'g1'] });
  expect(button('前移')).toBeDisabled();
  expect(button('晚餐，1道菜')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('分组名称')).toHaveValue('晚饭');
  expect(calls.some(call => call.method === 'PATCH')).toBe(false);
  fireEvent.click(button('后移'));
  await waitFor(() => expect(button('前移')).toBeEnabled());
  expect(calls.filter(call => call.method === 'PUT')[1]?.body).toEqual({ groupIds: ['g1', 'g2'] });
});

it('keeps the previous order on a rejected move and allows retry', async () => {
  server({ groups: [
    { id: 'g1', name: '午餐', position: 0, shops: [] }, { id: 'g2', name: '晚餐', position: 1, shops: [] },
  ], fail: method => method === 'PUT' ? Response.json({ error: { code: 'CANDIDATE_STATE_CONFLICT', message: 'conflict' } }, { status: 409 }) : undefined });
  render(<CandidatesPage onHome={vi.fn()} />);
  await screen.findByRole('button', { name: '午餐，0道菜' });
  fireEvent.click(screen.getByRole('button', { name: '管理' }));
  fireEvent.click(screen.getByRole('button', { name: '后移' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByRole('button', { name: '后移' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '前移' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '午餐，0道菜' })).toHaveAttribute('aria-pressed', 'true');
});
