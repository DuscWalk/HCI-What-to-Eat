import { fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { expect, it, vi } from 'vitest';
import { App } from './App';
import { defaultSettings } from './test/settingsFixture';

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
