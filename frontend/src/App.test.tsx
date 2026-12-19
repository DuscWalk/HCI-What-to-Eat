import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { defaultSettings } from './test/settingsFixture';

afterEach(() => { window.history.replaceState(null, '', '/'); });

it('opens the home tab from the root URL', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>().mockImplementation(async (path) => Response.json({
    data: path === '/api/v1/auth/me' ? null
      : path === '/api/v1/me/settings' ? defaultSettings : { items: [], total: 0, limit: 10 },
  })));
  render(<App />);

  expect(window.location.pathname).toBe('/');
  expect(await screen.findByRole('textbox', { name: '搜索商家或菜品' })).toBeVisible();
  expect(screen.getByRole('button', { name: '首页', current: 'page' })).toBeVisible();
  expect(await screen.findByRole('button', { name: /进入Super Model超模厨房/ })).toBeVisible();
  fireEvent.change(screen.getByRole('textbox', { name: '搜索商家或菜品' }), { target: { value: '不存在的店名' } });
  expect(await screen.findByRole('heading', { name: '暂无相关商家' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '候选' }));
  expect(screen.getByRole('button', { name: '登录' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '注册' }));
  expect(screen.getByRole('heading', { name: '注册' })).toBeVisible();
  expect(screen.getByLabelText('账号')).toBeVisible();
  expect(screen.getByLabelText('密码')).toBeVisible();
});

it('retries loading the home catalog and switches between settings and records', async () => {
  let catalogOffline = true;
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (path) => {
    if (catalogOffline && String(path).startsWith('/api/v1/discovery?')) throw new TypeError('offline');
    if (path === '/api/v1/auth/session') return new Response(null, { status: 204 });
    return Response.json({
      data: path === '/api/v1/auth/me' ? { id: 'user-1', username: 'demo' }
        : path === '/api/v1/me/settings' ? defaultSettings : { items: [], total: 0, page: 1, pageSize: 10, limit: 10 },
    });
  });
  vi.stubGlobal('fetch', fetch);
  render(<StrictMode><App /></StrictMode>);

  expect(await screen.findByRole('heading', { name: '商家列表加载失败' })).toBeVisible();
  catalogOffline = false;
  fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
  expect(await screen.findByRole('button', { name: /进入Super Model超模厨房/ })).toBeVisible();
  expect(screen.queryByRole('heading', { name: '商家列表加载失败' })).toBeNull();

  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  expect(await screen.findByRole('heading', { name: '饮食偏好' })).toBeVisible();
  expect(screen.getByRole('heading', { name: '个性化' })).toBeVisible();
  expect(nav.getByRole('button', { name: '个性化' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(nav.getByRole('button', { name: '记录' }));
  expect(await screen.findByRole('heading', { name: '我的记录' })).toBeVisible();
  expect(await screen.findByText('暂无记录')).toBeVisible();
  expect(screen.queryByText('模块 C · 记录与记忆')).not.toBeInTheDocument();
  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  expect(await screen.findByRole('heading', { name: '饮食偏好' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '管理历史记录' }));
  expect(nav.getByRole('button', { name: '记录' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(nav.getByRole('button', { name: '首页' }));
  expect(nav.getByRole('button', { name: '首页', current: 'page' })).toBeVisible();
  expect(fetch.mock.calls.some(([path]) => String(path).includes('/api/v1/records/shops'))).toBe(true);

  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  const accountButton = screen.getByRole('button', { name: '账号 demo' });
  expect(accountButton).toHaveTextContent('de');
  expect(screen.queryByRole('button', { name: '退出登录' })).not.toBeInTheDocument();
  fireEvent.click(accountButton);
  expect(accountButton).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
  expect(await screen.findByRole('button', { name: '首页', current: 'page' })).toBeVisible();
  expect(fetch.mock.calls.some(([path, options]) => path === '/api/v1/auth/session' && options?.method === 'DELETE')).toBe(true);
});

function mockAccount(account: { id: string; username: string } | null) {
  const fetch = vi.fn<typeof globalThis.fetch>(async path => Response.json({
    data: path === '/api/v1/auth/me' ? account
      : path === '/api/v1/me/settings' ? defaultSettings : { items: [], total: 0, page: 1, pageSize: 10, limit: 10 },
  }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('restores the current main tab on reload without adding a history entry or loading home first', async () => {
  const fetch = mockAccount({ id: 'user-1', username: 'demo' });
  window.history.replaceState({ other: 'preserved' }, '', '/preview');
  const length = window.history.length;
  let view = render(<App />);
  await screen.findByRole('button', { name: '首页', current: 'page' });
  for (const [button, label, heading] of [
    ['候选', '候选', '我的候选'],
    ['个性化', '个性化', '饮食偏好'],
    ['管理历史记录', '记录', '我的记录'],
  ]) {
    fireEvent.click(screen.getByRole('button', { name: button }));
    await screen.findByRole('heading', { name: heading });
    view.unmount();
    fetch.mockClear();
    view = render(<App />);
    const nav = within(await screen.findByRole('navigation', { name: '主导航' }));
    expect(nav.getByRole('button', { name: label, current: 'page' })).toBeVisible();
    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
    if (label !== '记录') expect(fetch.mock.calls.some(([url]) => String(url).startsWith('/api/v1/discovery?'))).toBe(false);
  }
  expect(window.history.state.other).toBe('preserved');
  expect(window.history.length).toBe(length);
  expect(window.location.pathname).toBe('/preview');
});

it('keeps guest tabs on refresh but starts a different account or a new visit at home', async () => {
  mockAccount(null);
  let view = render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '记录' }));
  view.unmount();
  view = render(<App />);
  expect(await screen.findByRole('button', { name: '记录', current: 'page' })).toBeVisible();
  expect(screen.getByRole('button', { name: '登录' })).toBeVisible();
  view.unmount();

  mockAccount({ id: 'user-2', username: 'other' });
  view = render(<App />);
  expect(await screen.findByRole('button', { name: '首页', current: 'page' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '个性化' }));
  view.unmount();
  window.history.replaceState(null, '', '/preview');
  render(<App />);
  expect(await screen.findByRole('button', { name: '首页', current: 'page' })).toBeVisible();
});

it('ignores an unknown tab and still lets the user navigate when history writes fail', async () => {
  mockAccount(null);
  window.history.replaceState({ wteTab: { accountId: null, tab: 'unknown' } }, '');
  const replace = vi.spyOn(window.history, 'replaceState').mockImplementation(() => { throw new DOMException(); });
  try {
    render(<App />);
    expect(await screen.findByRole('button', { name: '首页', current: 'page' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '候选' }));
    expect(screen.getByRole('button', { name: '候选', current: 'page' })).toBeVisible();
  } finally {
    replace.mockRestore();
  }
});

function pullPage(target: HTMLElement) {
  fireEvent.touchStart(target, { touches: [{ clientX: 140, clientY: 120 }] });
  fireEvent.touchMove(target, { touches: [{ clientX: 142, clientY: 233 }] });
  fireEvent.touchEnd(target, { touches: [] });
}

it('refreshes settings in place, ignores overlapping pulls and recovers from a stalled read', async () => {
  const fetch = mockAccount({ id: 'user-1', username: 'demo' });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '个性化' }));
  const title = await screen.findByRole('heading', { name: '饮食偏好' });
  const more = screen.getByRole('button', { name: '更多设置' });
  fireEvent.click(more);
  const slider = screen.getByRole('slider', { name: '清淡的推荐强度' });
  fetch.mockClear();
  let finish!: (value: Response) => void;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  vi.useFakeTimers();
  try {
    pullPage(title);
    expect(screen.getByText('正在刷新…')).toBeVisible();
    pullPage(title);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [path, options] = fetch.mock.calls[0];
    expect(path).toBe('/api/v1/me/settings');
    expect(options?.method).toBe('GET');
    expect(slider).toBeVisible();
    expect(more).toHaveAttribute('aria-expanded', 'true');
    await act(async () => vi.advanceTimersByTimeAsync(8_000));
    expect(options?.signal?.aborted).toBe(true);
    expect(screen.queryByText('正在刷新…')).toBeNull();
    expect(slider).toBeVisible();
    fetch.mockResolvedValueOnce(Response.json({ data: { ...defaultSettings, preferences: { tasteWeights: { 清淡: 76 } } } }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '刷新失败，重试' })));
    expect(slider).toHaveValue('76');
    await act(async () => finish(Response.json({ data: defaultSettings })));
    expect(slider).toHaveValue('76');
    expect(screen.queryByText('正在刷新…')).toBeNull();
    expect(more).toHaveAttribute('aria-expanded', 'true');
  } finally { vi.useRealTimers(); }
});

it('refreshes the current records filter and cancels a pending pull when leaving', async () => {
  const fetch = mockAccount({ id: 'user-1', username: 'demo' });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '记录' }));
  await screen.findByText('暂无记录');
  const filter = screen.getByRole('button', { name: '候选未选' });
  fireEvent.click(filter);
  const empty = await screen.findByText('暂无此类记录');
  fetch.mockClear();
  fetch.mockImplementationOnce(() => new Promise(() => {}));
  pullPage(empty);
  expect(screen.getByText('正在刷新…')).toBeVisible();
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  expect(empty).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toContain('/records/shops?page=1&pageSize=10&kind=CANDIDATE_NOT_SELECTED');
  fireEvent.click(screen.getByRole('button', { name: '个性化' }));
  await screen.findByRole('heading', { name: '饮食偏好' });
  expect(init?.signal?.aborted).toBe(true);
  expect(screen.queryByText('正在刷新…')).toBeNull();
});

it('clears a lost gesture and lets the next pull refresh guest status without navigation', async () => {
  const fetch = mockAccount(null);
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '个性化' }));
  const title = screen.getByRole('heading', { name: '个性化' });
  fetch.mockClear();
  vi.useFakeTimers();
  try {
    fireEvent.touchStart(title, { touches: [{ clientX: 120, clientY: 80 }] });
    fireEvent.touchMove(title, { touches: [{ clientX: 120, clientY: 186 }] });
    expect(screen.getByText('松开刷新')).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.queryByText('松开刷新')).toBeNull();
    fireEvent.touchEnd(title, { touches: [] });
    expect(fetch).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) {
      await act(async () => pullPage(title));
      expect(screen.queryByText('正在刷新…')).toBeNull();
      expect(screen.getByRole('button', { name: '个性化', current: 'page' })).toBeVisible();
    }
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(Array(3).fill('/api/v1/auth/me'));
  } finally { vi.useRealTimers(); }
});

it('keeps a settings write when a pull started before the edit returns late', async () => {
  const fetch = mockAccount({ id: 'user-1', username: 'demo' });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '个性化' }));
  const title = await screen.findByRole('heading', { name: '饮食偏好' });
  const toggle = screen.getByRole('switch', { name: '饮食偏好' });
  fetch.mockClear();
  let finish!: (response: Response) => void;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  pullPage(title);
  expect(screen.getByText('正在刷新…')).toBeVisible();
  fetch.mockResolvedValueOnce(Response.json({ data: { ...defaultSettings, consents: { ...defaultSettings.consents, taste: true } } }));
  await act(async () => { fireEvent.click(toggle); });
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(toggle).toBeChecked();
  await act(async () => finish(Response.json({ data: defaultSettings })));
  expect(screen.queryByText('正在刷新…')).toBeNull();
  expect(toggle).toBeChecked();
});

it('updates expanded record details in place and keeps the current shop open', async () => {
  let name = '鸡腿饭';
  const shop = { shopId: 's1', shopName: '小满食堂', counts: { selected: 1 }, lastOccurredAt: '2026-12-01T12:00:00Z' };
  const fetch = vi.fn<typeof globalThis.fetch>(async path => {
    const items = String(path).includes('/records/shops?') ? [shop] : String(path).includes('/records?')
      ? [{ id: 'r1', kind: 'SELECTED', occurredAt: shop.lastOccurredAt, dishes: [{ dishNameSnapshot: name }] }] : [];
    return Response.json({ data: path === '/api/v1/auth/me' ? { id: 'demo', username: 'demo' }
      : path === '/api/v1/me/settings' ? defaultSettings : { items, total: items.length, limit: 10 } });
  });
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '记录' }));
  const shopButton = await screen.findByRole('button', { name: /小满食堂/ });
  fireEvent.click(shopButton);
  await screen.findByText(name);
  name = '牛肉面';
  fetch.mockClear();
  pullPage(shopButton);
  expect(screen.getByText('鸡腿饭')).toBeVisible();
  expect(await screen.findByText(name)).toBeVisible();
  expect(shopButton).toHaveAttribute('aria-expanded', 'true');
  expect(fetch.mock.calls.map(([url]) => url).sort()).toEqual([
    '/api/v1/records/shops?page=1&pageSize=10', '/api/v1/records?shopId=s1&page=1&pageSize=10',
  ]);
});
