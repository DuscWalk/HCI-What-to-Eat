import { fireEvent, render, screen, within } from '@testing-library/react';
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
  expect(await screen.findByRole('heading', { name: '暂无相关商家' })).toBeVisible();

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
