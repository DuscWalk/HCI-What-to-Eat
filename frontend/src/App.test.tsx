import { fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { expect, it, vi } from 'vitest';
import { App } from './App';
import { defaultSettings } from './test/settingsFixture';

it('retries bootstrap and switches between settings and real records', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValueOnce(new TypeError('offline'))
    .mockImplementation(async (path) => Response.json({
      data: path === '/api/v1/session' ? { expiresAt: '2026-12-29T00:00:00.000Z' }
        : String(path).includes('/records/shops') ? { items: [], total: 0, page: 1, pageSize: 10 } : defaultSettings,
    }));
  vi.stubGlobal('fetch', fetch);
  render(<StrictMode><App /></StrictMode>);

  expect(await screen.findByRole('heading', { name: '服务连接失败' })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe('/api/v1/session');
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('heading', { name: '口味偏好' })).toBeVisible();
  expect(fetch.mock.calls.map(([path]) => path).slice(0, 3)).toEqual(['/api/v1/session', '/api/v1/session', '/api/v1/me/settings']);
  expect(screen.getByLabelText('匿名会话已连接')).toBeVisible();
  expect(screen.getByRole('heading', { name: '个性化' })).toBeVisible();

  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  expect(nav.getByRole('button', { name: '个性化' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(nav.getByRole('button', { name: '记录' }));
  expect(await screen.findByRole('heading', { name: '我的记录' })).toBeVisible();
  expect(await screen.findByText('暂无记录')).toBeVisible();
  expect(screen.queryByText('模块 C · 记录与记忆')).not.toBeInTheDocument();
  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  expect(screen.getByRole('heading', { name: '口味偏好' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '管理历史记录' }));
  expect(nav.getByRole('button', { name: '记录' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(nav.getByRole('button', { name: '个性化' }));
  expect(fetch.mock.calls.some(([path]) => String(path).includes('/api/v1/records/shops'))).toBe(true);
});

it('renders the mobile viewport frame and no business data while placeholders are pending', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ data: { expiresAt: '2026-12-29T00:00:00.000Z' } })));
  render(<App />);

  expect(await screen.findByRole('heading', { name: '个性化' })).toBeVisible();
  expect(document.querySelector('.app-frame')).not.toBeNull();
  expect(screen.getByText('今天吃什么')).toBeVisible();
  expect(screen.queryByText('少纠结一会儿，好好吃顿饭')).not.toBeInTheDocument();
  expect(document.querySelector('.stage-caption')).toBeNull();
  expect(screen.queryByText(/优惠券|下单|支付|演示工具|重置演示/)).not.toBeInTheDocument();
});
