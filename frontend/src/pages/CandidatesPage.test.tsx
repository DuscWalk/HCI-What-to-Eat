import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CandidatesPage } from './CandidatesPage';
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
function server(options: { groups?: Group[]; items?: { groupId: string; dish: typeof rice; quantity?: number }[]; fail?: (method: string, url: string) => Response | undefined } = {}) {
  const groups: Group[] = options.groups ?? [{ id: 'g1', name: '分组1', position: 0, shops: [] }];
  let items = (options.items ?? []).map(item => ({ groupId: item.groupId, dishId: item.dish.id, dish: item.dish, quantity: item.quantity ?? 1, status: 'ACTIVE', chosenListingId: null, chosenListingState: 'NONE', canRestore: false }));
  const calls: { method: string; url: string; body?: unknown }[] = [];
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
    const shopMatch = url.match(/candidate-groups\/([^/]+)\/shops\/([^/?]+)/);
    if (shopMatch) { const target = groups.find(g => g.id === shopMatch[1])!; target.shops = [...target.shops.filter(s => s.shopId !== shopMatch[2]), { shopId: shopMatch[2]!, shopListingId: body.shopListingId }]; return Response.json({ data: target }); }
    const groupMatch = url.match(/candidate-groups\/([^/?]+)$/);
    if (groupMatch && method === 'PATCH') { const target = groups.find(g => g.id === groupMatch[1])!; target.name = body.name; return Response.json({ data: target }); }
    if (groupMatch && method === 'DELETE') { groups.splice(groups.findIndex(g => g.id === groupMatch[1]), 1); items = items.filter(i => i.groupId !== groupMatch[1]); if (!groups.length) groups.push({ id: 'g9', name: '分组1', position: 0, shops: [] }); return new Response(null, { status: 204 }); }
    if (url.includes('/selections/batch')) return Response.json({ data: { items: body.items } }, { status: 201 });
    const dishMatch = url.match(/candidates\/([^/?]+)/);
    if (dishMatch && method === 'DELETE') { items = items.filter(i => !(i.groupId === group && i.dishId === dishMatch[1])); return new Response(null, { status: 204 }); }
    if (dishMatch && method === 'PATCH') { const row = items.find(i => i.groupId === group && i.dishId === dishMatch[1])!; row.quantity = body.quantity; return Response.json({ data: row }); }
    if (url.includes('/candidates') && method === 'DELETE') { items = items.filter(i => i.groupId !== group); return new Response(null, { status: 204 }); }
    if (url.includes('/candidates')) return Response.json({ data: { items, total: items.length, page: 1, pageSize: 100, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
    throw new Error(`unexpected ${method} ${url}`);
  }));
  return { calls, groups };
}

it('splits a group by platform and shop, charges delivery once per shop and lets each shop switch platform', async () => {
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice, quantity: 2 }, { groupId: 'g1', dish: soup }, { groupId: 'g1', dish: noodle }] });
  render(<CandidatesPage onHome={() => {}} />);
  // 谷香小馆：美团 (2300-300)×2 + (800-300) + 300 = 4800；饿了么 (2500-300)×2 + (700-300) + 300 = 5100，默认美团。
  const meituan = await screen.findByRole('region', { name: '美团' });
  const guxiangCard = within(meituan).getByRole('article', { name: '谷香小馆' });
  expect(within(guxiangCard).getByText('¥48.00')).toBeVisible();
  expect(within(guxiangCard).getByText('¥20.00/份')).toBeVisible();
  const platforms = within(guxiangCard).getByRole('group', { name: '谷香小馆的下单平台' });
  expect(within(platforms).getByRole('button', { name: /美团/ })).toHaveAttribute('aria-pressed', 'true');
  expect(within(platforms).getByRole('button', { name: /饿了么.*¥51\.00/ })).toHaveAttribute('aria-pressed', 'false');
  // 面面俱到只有饿了么，不出平台选择。
  const eleme = screen.getByRole('region', { name: '饿了么' });
  expect(within(eleme).getByRole('article', { name: '面面俱到' })).toBeVisible();
  expect(screen.queryByRole('group', { name: '面面俱到的下单平台' })).not.toBeInTheDocument();
  // 不能跨店下单：结算条按店分别列出估价，没有两家店加起来的 ¥66.00。
  const orders = screen.getByRole('list', { name: '各店估价' });
  expect(within(orders).getAllByRole('listitem').map(li => li.textContent)).toEqual(['谷香小馆¥48.00', '面面俱到¥18.00']);
  expect(screen.getByText('分 2 单')).toBeVisible();
  expect(screen.queryByText('¥66.00')).not.toBeInTheDocument();

  fireEvent.click(within(platforms).getByRole('button', { name: /饿了么/ }));
  await waitFor(() => expect(within(screen.getByRole('region', { name: '饿了么' })).getByRole('article', { name: '谷香小馆' })).toBeVisible());
  expect(screen.queryByRole('region', { name: '美团' })).not.toBeInTheDocument();
  expect(calls).toContainEqual({ method: 'PUT', url: '/api/v1/candidate-groups/g1/shops/shop-1', body: { shopListingId: 'shop-1-e' } });
});

it('records the whole group at once, one selection per shop, and reuses request IDs on retry', async () => {
  let failures = 1;
  const { calls } = server({ items: [{ groupId: 'g1', dish: rice }, { groupId: 'g1', dish: noodle }],
    fail: (method, url) => url.includes('/selections/batch') && failures-- > 0 ? Response.json({ error: { code: 'DATABASE_BUSY', message: 'busy' } }, { status: 503 }) : undefined });
  render(<CandidatesPage onHome={() => {}} onRecords={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '就选这组' }));
  expect(await screen.findByText('服务正忙，请稍后重试。')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '就选这组' }));
  expect(await screen.findByText('已记录本次选择')).toBeVisible();
  const batches = calls.filter(call => call.url.endsWith('/selections/batch'));
  expect(batches).toHaveLength(2);
  expect(batches[0]!.body).toEqual(batches[1]!.body);
  expect(batches[0]!.body).toEqual({ items: [
    { requestId: expect.any(String), shopId: 'shop-1', shopListingId: 'shop-1-m', dishIds: ['dish-1'] },
    { requestId: expect.any(String), shopId: 'shop-2', shopListingId: 'shop-2-e', dishIds: ['dish-3'] },
  ] });
  // 选定后这组还在。
  expect(screen.getByRole('heading', { name: '鸡腿饭' })).toBeVisible();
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
  expect(screen.getByRole('button', { name: '帮我随机选一组' })).toBeVisible();
  fireEvent.click(tabs.getByRole('button', { name: '新建分组' }));
  await waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith('g3'));
  expect(await screen.findByText('这组还没有菜')).toBeVisible();
  expect(screen.queryByRole('button', { name: '就选这组' })).not.toBeInTheDocument();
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
  expect(await screen.findByText('这组还没有菜')).toBeVisible();
  expect(calls.filter(call => call.method === 'DELETE').map(call => call.url)).toEqual(['/api/v1/candidates/dish-1?groupId=g1', '/api/v1/candidates/dish-1?groupId=g1']);

  fireEvent.click(screen.getByRole('button', { name: '管理' }));
  fireEvent.change(screen.getByRole('textbox', { name: '分组名称' }), { target: { value: ' 宵夜 ' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('button', { name: '宵夜，0道菜' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '删除这组' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: '删除「宵夜」？' })).getByRole('button', { name: '确认删除' }));
  expect(await screen.findByRole('button', { name: '分组1，0道菜' })).toBeVisible();
  expect(calls).toContainEqual({ method: 'PATCH', url: '/api/v1/candidate-groups/g1', body: { name: '宵夜' } });
});
