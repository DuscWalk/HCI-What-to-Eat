import { fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { expect, it, vi } from 'vitest';
import { App } from './App';
import { defaultSettings } from './test/settingsFixture';

it('opens the home tab from the root URL', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>().mockImplementation(async (path) => Response.json({
    data: path === '/api/v1/session' ? { expiresAt: '2026-12-29T00:00:00.000Z' }
      : path === '/api/v1/me/settings' ? defaultSettings : { items: [], total: 0, limit: 10 },
  })));
  render(<App />);

  expect(window.location.pathname).toBe('/');
  expect(screen.getByRole('textbox', { name: '搜索商家或菜品' })).toBeVisible();
  expect(screen.getByRole('button', { name: '首页', current: 'page' })).toBeVisible();
  expect(await screen.findByRole('heading', { name: '没有找到相关商家' })).toBeVisible();
});

it('retries loading the home catalog and switches between settings and records', async () => {
  let catalogOffline = true;
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (path) => {
    if (catalogOffline && String(path).startsWith('/api/v1/discovery?')) throw new TypeError('offline');
    return Response.json({
      data: path === '/api/v1/session' ? { expiresAt: '2026-12-29T00:00:00.000Z' }
        : path === '/api/v1/me/settings' ? defaultSettings : { items: [], total: 0, page: 1, pageSize: 10, limit: 10 },
    });
  });
  vi.stubGlobal('fetch', fetch);
  render(<StrictMode><App /></StrictMode>);

  expect(await screen.findByRole('heading', { name: '商家暂时加载失败' })).toBeVisible();
  catalogOffline = false;
  fireEvent.click(screen.getByRole('button', { name: '重试加载' }));
  expect(await screen.findByRole('heading', { name: '没有找到相关商家' })).toBeVisible();

  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  expect(await screen.findByRole('heading', { name: '口味偏好' })).toBeVisible();
  expect(screen.getByRole('heading', { name: '个性化' })).toBeVisible();
  expect(nav.getByRole('button', { name: '个性化' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(nav.getByRole('button', { name: '记录' }));
  expect(await screen.findByRole('heading', { name: '我的记录' })).toBeVisible();
  expect(await screen.findByText('暂无记录')).toBeVisible();
  expect(screen.queryByText('模块 C · 记录与记忆')).not.toBeInTheDocument();
  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  expect(await screen.findByRole('heading', { name: '口味偏好' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '管理历史记录' }));
  expect(nav.getByRole('button', { name: '记录' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(nav.getByRole('button', { name: '首页' }));
  expect(nav.getByRole('button', { name: '首页', current: 'page' })).toBeVisible();
  expect(fetch.mock.calls.some(([path]) => String(path).includes('/api/v1/records/shops'))).toBe(true);
});
