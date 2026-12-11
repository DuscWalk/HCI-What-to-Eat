import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CandidatesPage } from './CandidatesPage';
import { defaultSettings } from '../test/settingsFixture';

it('shows each platform’s own dish price and ETA and submits the shop listing ID', async () => {
  const inputs: unknown[] = [];
  const dish = { id: 'dish-1', name: '鸡腿饭', imageUrl: null,
    shop: { id: 'shop-1', name: '谷香小馆', platformListings: [
      { id: 'shop-m', platformCode: 'MEITUAN', availability: 'AVAILABLE' },
      { id: 'shop-e', platformCode: 'ELEME', availability: 'AVAILABLE' },
    ] }, offers: [
      { id: 'offer-m', shopListingId: 'shop-m', platformCode: 'MEITUAN', availability: 'AVAILABLE', priceStatus: 'COMPLETE', price: { totalCents: 2380 }, etaMinutes: 30 },
      { id: 'offer-e', shopListingId: 'shop-e', platformCode: 'ELEME', availability: 'AVAILABLE', priceStatus: 'INCOMPLETE', price: { totalCents: null }, etaMinutes: null },
    ], lowestComparableOfferId: 'offer-m' };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (String(url).endsWith('/selections')) { inputs.push(JSON.parse(String(init?.body))); return Response.json({ data: { id: 'record-1' } }); }
    return Response.json({ data: String(url).includes('/me/settings') ? defaultSettings : { items: [{ dishId: dish.id, dish, status: 'ACTIVE', chosenListingId: null, chosenListingState: 'NONE', canRestore: false }], total: 1, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  }));
  render(<CandidatesPage onHome={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '选这家' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('radio', { name: '不指定平台' })).toBeChecked();
  expect(dialog.getByRole('radio', { name: /美团.*¥23.80.*预计30分钟送达/ })).toBeEnabled();
  expect(dialog.getByRole('radio', { name: /饿了么.*金额未知.*送达时间未知/ })).toBeEnabled();
  fireEvent.click(dialog.getByRole('radio', { name: /美团/ }));
  fireEvent.click(dialog.getByRole('button', { name: '确认选定' }));
  await waitFor(() => expect(inputs).toHaveLength(1));
  expect(inputs[0]).toEqual({ requestId: expect.any(String), shopId: 'shop-1', shopListingId: 'shop-m', dishIds: ['dish-1'] });
});

it('reuses the confirmation requestId on retry and preserves the candidate', async () => {
  const inputs: unknown[] = [];
  const dish = { id: 'dish-1', name: '鸡腿饭', imageUrl: null, shop: { id: 'shop-1', name: '谷香小馆', platformListings: [] }, offers: [], lowestComparableOfferId: null };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (String(url).endsWith('/selections')) {
      inputs.push(JSON.parse(String(init?.body)));
      if (inputs.length === 1) throw new TypeError('network');
      return Response.json({ data: { id: 'record-1' } });
    }
    return Response.json({ data: String(url).includes('/me/settings') ? defaultSettings : { items: [{ dishId: dish.id, dish, status: 'ACTIVE', chosenListingId: null, chosenListingState: 'NONE', canRestore: false }], total: 1, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  }));
  render(<CandidatesPage onHome={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '选这家' }));
  fireEvent.click(screen.getByRole('button', { name: '确认选定' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '确认选定' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '确认选定' }));
  expect(await screen.findByText('已记录本次选择')).toBeVisible();
  expect(inputs).toHaveLength(2);
  expect(inputs[0]).toEqual(inputs[1]);
  expect(inputs[0]).toEqual({ requestId: expect.any(String), shopId: 'shop-1', shopListingId: null, dishIds: ['dish-1'] });
  expect(screen.getByText('鸡腿饭')).toBeVisible();
});

it('shows an empty collection and random null without creating a selection', async () => {
  const writes: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (init?.method && init.method !== 'GET') writes.push(String(url));
    return Response.json({ data: String(url).includes('/me/settings') ? defaultSettings : String(url).includes('/random') ? { item: null } : { items: [], total: 0, page: 1, pageSize: 100, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  }));
  render(<CandidatesPage onHome={() => {}} />);
  expect(await screen.findByText('还没有候选')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '帮我随机选一个' }));
  expect(await screen.findByText('暂无可抽取候选')).toBeVisible();
  expect(writes).toEqual([]);
});

it('keeps candidates after a failed removal and permits retry', async () => {
  const dish = { id: 'dish-1', name: '鸡腿饭', imageUrl: null, shop: { id: 'shop-1', name: '谷香小馆', platformListings: [] }, offers: [], lowestComparableOfferId: null };
  let removes = 0;
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (init?.method === 'DELETE') { removes++; return Response.json({ error: { code: 'REMOVE_FAILED', message: '移除失败' } }, { status: 500 }); }
    return Response.json({ data: String(url).includes('/me/settings') ? defaultSettings : { items: [{ dishId: dish.id, dish, status: 'ACTIVE', chosenListingId: null, chosenListingState: 'NONE', canRestore: false }], total: 1, capabilities: { retentionConfigured: false, restoreConfigured: false } } });
  }));
  render(<CandidatesPage onHome={() => {}} />);
  expect(await screen.findByText('鸡腿饭')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '管理' }));
  fireEvent.click(screen.getByRole('button', { name: '移除鸡腿饭' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('移除失败'));
  expect(screen.getByText('鸡腿饭')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '移除鸡腿饭' }));
  await waitFor(() => expect(removes).toBe(2));
});
