import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SettingsDTO, SettingsPatchInput } from '../api';
import { defaultSettings } from '../test/settingsFixture';
import '../test/pointerEvent';
import { SettingsPage } from './SettingsPage';

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

function mockSettings(initial = defaultSettings) {
  let data = initial;
  const fetch = vi.fn<typeof globalThis.fetch>(async (path, init) => {
    if (path !== '/api/v1/me/settings') throw new Error('Unexpected API path');
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body)) as SettingsPatchInput;
      data = {
        preferences: { ...data.preferences, ...patch.preferences },
        settings: { ...data.settings, ...patch.settings },
        consents: { ...data.consents, ...patch.consents },
      };
    } else if (init?.method !== 'GET') {
      throw new Error('Unexpected API method');
    }
    return Response.json({ data });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function openSettings(initial?: SettingsDTO, { more = false } = {}) {
  const fetch = mockSettings(initial);
  render(<SettingsPage />);
  await screen.findByRole('heading', { name: '饮食偏好' });
  if (more) fireEvent.click(moreToggle());
  return fetch;
}

const withPrefs = (preferences: Partial<SettingsDTO['preferences']>, consents: Partial<SettingsDTO['consents']> = {}) => ({
  ...defaultSettings,
  preferences: { ...defaultSettings.preferences, ...preferences },
  consents: { ...defaultSettings.consents, ...consents },
});

function expectPatches(fetch: ReturnType<typeof mockSettings>, ...patches: SettingsPatchInput[]) {
  const calls = fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH');
  expect(calls).toStrictEqual(patches.map((patch) => ['/api/v1/me/settings', {
    method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  }]));
}

const button = (name: string) => screen.getByRole('button', { name });
const toggle = (name: string) => screen.getByRole('switch', { name });
const currentLimit = () => screen.getByLabelText('当前每组菜品上限');
const customMinutes = () => screen.getByRole('textbox', { name: '自定义时长' });
const region = (name: string) => within(screen.getByRole('region', { name }));
const moreToggle = () => screen.getByRole('button', { name: /^更多设置/ });
const slider = (tag: string) => screen.getByRole('slider', { name: `${tag}的推荐强度` });
const cloud = () => within(screen.getByRole('group', { name: '饮食偏好词云' }));
const word = (tag: string) => cloud().getByRole('button', { name: `查看${tag}偏好来源` });
const words = () => cloud().getAllByRole('button').map(item => item.textContent);
const textOf = (tag: string) => word(tag).querySelector<HTMLElement>('.taste-key-text')!;
const size = (tag: string) => {
  const { fontSize, transform } = textOf(tag).style;
  return Number.parseFloat(fontSize) * Number(transform.match(/^scale\((.+)\)$/)?.[1]);
};

/** Drag a slider and let go: one PATCH per release. */
async function drag(tag: string, weight: number) {
  fireEvent.change(slider(tag), { target: { value: String(weight) } });
  fireEvent.pointerUp(slider(tag));
  await waitFor(() => expect(slider(tag)).toBeEnabled());
}
const toastOf = (text: string) => screen.getByText(text).closest('.toast');

describe('SettingsPage', () => {
  it('loads contract defaults from GET: a neutral word cloud, default sliders, consents below, more settings folded', async () => {
    const fetch = mockSettings();
    render(<SettingsPage />);

    expect(screen.getByRole('status')).toHaveTextContent('正在加载设置');
    expect(await screen.findByRole('heading', { name: '饮食偏好' })).toBeVisible();
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/me/settings', { method: 'GET', credentials: 'include', signal: expect.any(AbortSignal) }]]);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
      .toEqual(['饮食偏好', '数据授权', '更多设置']);
    for (const tag of ['家常', '清淡', '香辣', '酸辣', '甜口']) {
      expect(slider(tag)).toHaveValue('50');
      expect(slider(tag)).toHaveAttribute('aria-valuetext', '默认强度，50');
    }
    expect(words().sort()).toEqual(['家常', '清淡', '香辣', '酸辣', '甜口'].sort());
    for (const item of cloud().getAllByRole('button')) expect(item).toHaveAccessibleDescription('默认强度');
    expect(toggle('饮食偏好')).not.toBeChecked();
    expect(toggle('历史记录')).not.toBeChecked();
    expect(screen.queryByText(/忌口|不吃/)).not.toBeInTheDocument();

    expect(moreToggle()).toHaveAttribute('aria-expanded', 'false');
    expect(moreToggle()).toHaveTextContent(/^更多设置$/);
    expect(screen.queryByRole('switch', { name: '显示“随机选一组”按钮' })).not.toBeInTheDocument();
    fireEvent.click(moreToggle());
    expect(button('不提醒')).toHaveAttribute('aria-pressed', 'true');
    expect(currentLimit()).toHaveTextContent('5');
    expect(toggle('显示“随机选一组”按钮')).toBeChecked();
    expect(button('自定义')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: '自定义时长' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '每次推荐店数' })).not.toBeInTheDocument();
  });

  it('shows a load error and retries the real GET rather than applying client defaults', async () => {
    const fetch = mockSettings({
      ...withPrefs({ tasteWeights: { 清淡: 100, 香辣: 0 } }, { taste: true }),
      settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 420 },
    }).mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    render(<SettingsPage />);

    expect(await screen.findByRole('heading', { name: '设置加载失败' })).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(button('重试'));
    expect(await screen.findByRole('slider', { name: '清淡的推荐强度' })).toBeVisible();
    expect(slider('清淡')).toHaveAttribute('aria-valuetext', '增加推荐，100');
    expect(slider('香辣')).toHaveAttribute('aria-valuetext', '减少推荐，0');
    expect(word('清淡')).toHaveAccessibleDescription('增加推荐');
    expect(word('香辣')).toHaveAccessibleDescription('减少推荐');
    fireEvent.click(moreToggle());
    fireEvent.click(button('自定义'));
    expect(customMinutes()).toHaveValue('7');
    expect(screen.getByText('7 分钟')).toBeVisible();
    expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  });

  it('updates the word cloud while dragging and saves the whole weight map once on release', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    fireEvent.change(slider('清淡'), { target: { value: '100' } });
    expect(slider('清淡')).toHaveAttribute('aria-valuetext', '增加推荐，100');
    expect(word('清淡')).toHaveAccessibleDescription('增加推荐');
    expect(word('清淡')).toHaveAttribute('data-active', 'true');
    expectPatches(fetch);

    fireEvent.change(slider('清淡'), { target: { value: '90' } });
    slider('清淡').focus();
    fireEvent.pointerUp(slider('清淡'));
    await waitFor(() => expect(slider('清淡')).toBeEnabled());
    await waitFor(() => expect(slider('清淡')).toHaveFocus());
    await drag('香辣', 20);
    expect(slider('香辣')).toHaveAttribute('aria-valuetext', '减少推荐，20');
    expect(word('清淡')).toHaveAccessibleDescription('增加推荐');
    expect(word('香辣')).toHaveAccessibleDescription('减少推荐');
    fireEvent.click(word('香辣'));
    expect(screen.getByRole('status')).toHaveTextContent('香辣 · 减少推荐');
    const hot = size('香辣');
    await drag('清淡', 50);
    expect(word('清淡')).toHaveAccessibleDescription('默认强度');
    expect(size('香辣')).toBe(hot);
    expect(slider('清淡')).toHaveValue('50');
    expectPatches(fetch,
      { preferences: { tasteWeights: { 清淡: 90 } } },
      { preferences: { tasteWeights: { 清淡: 90, 香辣: 20 } } },
      { preferences: { tasteWeights: { 香辣: 20 } } },
    );
  });

  it('keeps every word in the same row across neutral and changes only the active word', async () => {
    const fetch = await openSettings(withPrefs({ tasteWeights: { 海鲜: 80, 甜口: 60 } }, { taste: true }));
    const input = slider('清淡');
    const initial = words();
    const original = word('清淡');
    const wordCloud = screen.getByRole('group', { name: '饮食偏好词云' });
    const text = textOf('清淡');
    const slot = original.style.width;
    const initialFont = text.style.fontSize;
    expect(wordCloud).toHaveAttribute('data-adjusting', 'false');
    const seaSize = size('海鲜');
    const neutral = size('清淡');
    let previous = 0;
    fireEvent.pointerDown(input);
    for (const weight of [0, 20, 46, 50, 54, 80, 100]) {
      fireEvent.change(input, { target: { value: String(weight) } });
      expect(word('清淡')).toBe(original);
      expect(wordCloud).toHaveAttribute('data-adjusting', 'true');
      expect(textOf('清淡')).toBe(text);
      expect(original.style.width).toBe(slot);
      expect(original.style.getPropertyValue('--weight')).toBe(`${weight}%`);
      expect(text.style.fontSize).toBe(initialFont);
      expect(word('清淡')).toHaveAttribute('data-active', 'true');
      expect(word('清淡')).toHaveAccessibleDescription(weight < 50 ? '减少推荐' : weight === 50 ? '默认强度' : '增加推荐');
      expect(size('清淡')).toBeGreaterThan(previous);
      previous = size('清淡');
      if (weight === 50) expect(previous).toBe(neutral);
      expect(size('海鲜')).toBe(seaSize);
      expect(words()).toEqual(initial);
    }
    expectPatches(fetch);
    fireEvent.pointerUp(input);
    await waitFor(() => expect(input).toBeEnabled());
    expect(word('清淡')).toHaveAttribute('data-active', 'false');
    expect(wordCloud).toHaveAttribute('data-adjusting', 'false');
    expect(size('清淡')).toBe(30);
    expect(words()).toEqual(initial);
    expectPatches(fetch, { preferences: { tasteWeights: { 海鲜: 80, 甜口: 60, 清淡: 100 } } });
  });

  it('keeps long and neutral custom tastes individually selectable, separate from unmatched tastes', async () => {
    const long = '超长'.repeat(16);
    await openSettings({
      ...withPrefs({ tasteWeights: { 清淡: 0, 香辣: 90, 海鲜: 80, 番茄: 30, 甜口: 60, 牛肉: 55, 生煎: 50, [long]: 50 } },
        { taste: true, history: true }),
      derived: { historyRecordCount: 1, historyDeltas: { 生煎: 3 }, effectiveWeights: { 生煎: 53 }, sources: { 生煎: ['素生煎'] }, unmatched: ['番茄'] },
    });
    expect(words()).toHaveLength(10);
    expect(word('番茄')).toHaveAccessibleDescription('暂未匹配到菜品');
    expect(word('生煎')).toHaveAccessibleDescription('增加推荐');
    expect(slider('生煎')).toHaveValue('50');
    fireEvent.click(word('生煎'));
    expect(screen.getByRole('status')).toHaveTextContent('近期点过：素生煎');
    fireEvent.click(word(long));
    expect(screen.getByRole('status')).toHaveTextContent(`${long} · 默认强度`);
    fireEvent.click(word(long));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('does not apply a saved or drafted manual setting until authorized', async () => {
    await openSettings(withPrefs({ tasteWeights: { 清淡: 95 } }));
    expect(word('清淡')).toHaveAccessibleDescription('默认强度');
    await drag('清淡', 20);
    expect(word('清淡')).toHaveAccessibleDescription('默认强度');
    fireEvent.click(button('开启授权'));
    await waitFor(() => expect(word('清淡')).toHaveAccessibleDescription('减少推荐'));
  });

  it('holds the midpoint through small pointer movements, then releases without affecting non-pointer input', async () => {
    const fetch = await openSettings();
    fireEvent.pointerDown(slider('酸辣'));
    const move = (raw: number, expected: number) => {
      fireEvent.change(slider('酸辣'), { target: { value: String(raw) } });
      expect(slider('酸辣')).toHaveValue(String(expected));
    };
    move(63, 63);
    move(53, 53);
    move(52, 50);
    move(47, 50);
    move(46, 46);
    move(47, 47);
    move(48, 50);
    move(53, 50);
    move(54, 54);
    move(47, 47); // Skipping the snap zone in a fast swipe must not catch the pointer.
    fireEvent.pointerUp(slider('酸辣'));
    await waitFor(() => expect(slider('酸辣')).toBeEnabled());

    // Without a drag (assistive technology setting the value) there is no detent.
    fireEvent.change(slider('家常'), { target: { value: '52' } });
    expect(slider('家常')).toHaveAttribute('aria-valuetext', '增加推荐，52');
    expect(slider('家常')).toHaveAttribute('step', '1');
    await waitFor(() => expectPatches(fetch,
      { preferences: { tasteWeights: { 酸辣: 47 } } },
      { preferences: { tasteWeights: { 酸辣: 47, 家常: 52 } } },
    ), { timeout: 2000 });
  });

  it('keeps the default on touch release but allows a small adjustment on the next drag', async () => {
    const fetch = await openSettings(withPrefs({ tasteWeights: { 清淡: 20 } }));
    const input = slider('清淡');
    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 300, 48));
    const finger = { pointerType: 'touch', pointerId: 6, clientX: 70, clientY: 24 };
    fireEvent.pointerDown(input, finger);
    fireEvent.pointerMove(input, { ...finger, clientX: 154 }); // 48 → 50
    expect(input).toHaveValue('50');
    fireEvent.pointerMove(input, { ...finger, clientX: 151 }); // 47，轻微回抖
    expect(input).toHaveValue('50');
    expectPatches(fetch);
    fireEvent.pointerUp(input, { ...finger, clientX: 169 }); // 53
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue('50');
    expectPatches(fetch, { preferences: { tasteWeights: {} } });

    fireEvent.pointerDown(input, finger);
    fireEvent.pointerUp(input, { ...finger, clientX: 64 });
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue('48');
    expectPatches(fetch, { preferences: { tasteWeights: {} } }, { preferences: { tasteWeights: { 清淡: 48 } } });
  });

  it('resets a custom taste by tapping near the center without removing it', async () => {
    const fetch = await openSettings(withPrefs({ tasteWeights: { 蒜香: 80 } }));
    const input = slider('蒜香');
    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 300, 48));
    const offCenter = { pointerType: 'touch', pointerId: 3, clientX: 151, clientY: 24 };
    fireEvent.pointerDown(input, offCenter);
    fireEvent.pointerUp(input, offCenter);
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue('47');
    const tap = { pointerType: 'touch', pointerId: 4, clientX: 166, clientY: 24 };
    fireEvent.pointerDown(input, tap);
    fireEvent.pointerUp(input, tap);
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue('50');
    expectPatches(fetch, { preferences: { tasteWeights: { 蒜香: 47 } } }, { preferences: { tasteWeights: { 蒜香: 50 } } });
  });

  it('accepts a short diagonal swipe anywhere on the row and keeps adjusting outside it until release', async () => {
    const fetch = await openSettings();
    const input = slider('家常');
    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 300, 48));
    const finger = { pointerType: 'touch', pointerId: 7, clientX: 70, clientY: 24 };
    fireEvent.pointerDown(input, finger);
    // 原生 range 在按下时可能先跳到落点，拖动仍应从原值开始。
    fireEvent.change(input, { target: { value: '20' } });
    fireEvent.pointerMove(input, { ...finger, clientX: 76, clientY: 33 });
    expect(input).toHaveValue('52');
    fireEvent.pointerMove(input, { ...finger, clientX: 100, clientY: 100 });
    expect(input).toHaveValue('60');
    expectPatches(fetch);
    fireEvent.pointerUp(input, { ...finger, clientX: 100, clientY: 100 });
    await waitFor(() => expect(input).toBeEnabled());
    expectPatches(fetch, { preferences: { tasteWeights: { 家常: 60 } } });
  });

  it('ignores scrolling and cancelled adjustments, but accepts a tap at the desired position', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    const input = slider('甜口');
    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 300, 48));
    const finger = { pointerType: 'touch', pointerId: 8, clientX: 250, clientY: 24 };
    fireEvent.pointerDown(input, finger);
    fireEvent.change(input, { target: { value: '80' } });
    fireEvent.pointerMove(input, { ...finger, clientX: 252, clientY: 7 });
    fireEvent.pointerUp(input, { ...finger, clientX: 275, clientY: 1 });
    expect(input).toHaveValue('50');
    fireEvent.pointerDown(input, finger);
    fireEvent.pointerMove(input, { ...finger, clientX: 220 });
    expect(input).toHaveValue('40');
    expect(word('甜口')).toHaveAccessibleDescription('减少推荐');
    fireEvent.pointerCancel(input, finger);
    expect(word('甜口')).toHaveAccessibleDescription('默认强度');
    expect(input).toHaveValue('50');
    expectPatches(fetch);
    fireEvent.pointerDown(input, finger);
    fireEvent.pointerUp(input, finger);
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue('80');
    expectPatches(fetch, { preferences: { tasteWeights: { 甜口: 80 } } });
  });

  it('moves by 5 per arrow key, clamps at the ends, and saves after a short pause instead of on every key', async () => {
    const fetch = await openSettings();
    fireEvent.keyDown(slider('清淡'), { key: 'ArrowRight' });
    fireEvent.keyDown(slider('清淡'), { key: 'ArrowUp' });
    expect(slider('清淡')).toHaveAttribute('aria-valuetext', '增加推荐，60');
    expectPatches(fetch);
    await waitFor(() => expectPatches(fetch, { preferences: { tasteWeights: { 清淡: 60 } } }), { timeout: 2000 });
    await waitFor(() => expect(slider('甜口')).toBeEnabled());

    for (let press = 0; press < 12; press += 1) fireEvent.keyDown(slider('甜口'), { key: 'ArrowLeft' });
    expect(slider('甜口')).toHaveAttribute('aria-valuetext', '减少推荐，0');
    await waitFor(() => expectPatches(fetch,
      { preferences: { tasteWeights: { 清淡: 60 } } },
      { preferences: { tasteWeights: { 清淡: 60, 甜口: 0 } } },
    ), { timeout: 2000 });
  });

  it('adds a trimmed custom taste at 增加推荐, shows its name, and removes it', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    const input = screen.getByRole('textbox', { name: '添加偏好' });
    fireEvent.change(input, { target: { value: '  麻辣  ' } });
    fireEvent.click(button('添加偏好'));
    expect(await screen.findByRole('slider', { name: '麻辣的推荐强度' })).toHaveValue('80');
    expect(input).toHaveValue('');
    expect(word('麻辣')).toHaveAccessibleDescription('增加推荐');

    await drag('麻辣', 50);
    expect(word('麻辣')).toHaveAccessibleDescription('默认强度');
    expect(slider('麻辣')).toHaveValue('50');
    fireEvent.click(button('移除偏好 麻辣'));
    await waitFor(() => expect(screen.queryByRole('slider', { name: '麻辣的推荐强度' })).not.toBeInTheDocument());
    expect(words()).not.toContain('麻辣');
    expectPatches(fetch,
      { preferences: { tasteWeights: { 麻辣: 80 } } },
      { preferences: { tasteWeights: { 麻辣: 50 } } },
      { preferences: { tasteWeights: {} } },
    );
  });

  it('rejects blank, overlong, listed and 21st tastes without calling PATCH', async () => {
    const tasteWeights = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`口味${i}`, 80]));
    const fetch = await openSettings(withPrefs({ tasteWeights }));
    const input = screen.getByRole('textbox', { name: '添加偏好' });
    for (const [value, message] of [
      ['   ', '请输入偏好名称'], ['长'.repeat(33), '不能超过 32 个字符'], [' 香辣 ', '该偏好已添加'], ['口味3', '该偏好已添加'], ['新口味', '最多可设置 20 种偏好'],
    ]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.click(button('添加偏好'));
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
    }
    expectPatches(fetch);
  });

  it('clears idle validation messages, restarting the timeout for repeated errors without losing input', async () => {
    const fetch = await openSettings(undefined, { more: true });
    vi.useFakeTimers();
    try {
      const taste = screen.getByRole('textbox', { name: '添加偏好' });
      fireEvent.click(button('添加偏好'));
      fireEvent.click(button('自定义'));
      fireEvent.change(customMinutes(), { target: { value: '61' } });
      fireEvent.click(button('确认'));
      act(() => { vi.advanceTimersByTime(2500); });
      fireEvent.click(button('添加偏好'));
      act(() => { vi.advanceTimersByTime(1600); });
      expect(screen.getByRole('alert')).toHaveTextContent('请输入偏好名称');
      expect(customMinutes()).toHaveAttribute('aria-invalid', 'false');
      expect(customMinutes()).toHaveValue('61');
      act(() => { vi.advanceTimersByTime(2500); });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(taste).toHaveAttribute('aria-invalid', 'false');
      expectPatches(fetch);
    } finally {
      vi.useRealTimers();
    }
  });

  it('PATCHes both preset and custom popup values including null', async () => {
    const fetch = await openSettings(undefined, { more: true });
    for (const name of ['5 分钟', '10 分钟', '20 分钟']) {
      fireEvent.click(button(name));
      await waitFor(() => expect(button(name)).toHaveAttribute('aria-pressed', 'true'));
      expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
    }
    fireEvent.click(button('自定义'));
    fireEvent.change(customMinutes(), { target: { value: ' 15 ' } });
    fireEvent.click(button('确认'));
    expect(await screen.findByText('15 分钟')).toBeVisible();
    expect(moreToggle()).toHaveTextContent(/^更多设置$/);
    fireEvent.click(button('不提醒'));
    await waitFor(() => expect(button('不提醒')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByText('15 分钟')).not.toBeInTheDocument();
    expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
    expect(screen.getAllByText('不提醒')).toHaveLength(1);
    expectPatches(fetch,
      { settings: { autoPopupAfterSeconds: 300 } }, { settings: { autoPopupAfterSeconds: 600 } },
      { settings: { autoPopupAfterSeconds: 1200 } }, { settings: { autoPopupAfterSeconds: 900 } },
      { settings: { autoPopupAfterSeconds: null } },
    );
  });

  it('opens the compact duration editor only after choosing 自定义', async () => {
    const fetch = await openSettings(undefined, { more: true });
    expect(screen.queryByRole('textbox', { name: '自定义时长' })).not.toBeInTheDocument();
    fireEvent.click(button('自定义'));
    expect(customMinutes()).toBeVisible();
    expectPatches(fetch);
    fireEvent.change(customMinutes(), { target: { value: '15' } });
    fireEvent.click(button('确认'));
    expect(await screen.findByText('15 分钟')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: '自定义时长' })).not.toBeInTheDocument();
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 900 } });
  });

  it('saves the recommended dish count independently of the candidate limits', async () => {
    const fetch = await openSettings(undefined, { more: true });
    const count = screen.getByLabelText('当前推荐菜品数量');
    expect(count).toHaveTextContent('3');
    fireEvent.click(button('增加推荐菜品数量'));
    await waitFor(() => expect(count).toHaveTextContent('4'));
    expect(currentLimit()).toHaveTextContent('5');
    expectPatches(fetch, { settings: { recommendationCount: 4 } });
  });

  it('confirms an explicit duration save only after success, including an unchanged value without another write', async () => {
    const fetch = await openSettings(undefined, { more: true });
    fireEvent.click(button('自定义'));
    fireEvent.change(customMinutes(), { target: { value: '15' } });
    fireEvent.click(button('确认'));
    expect(button('确认')).toBeDisabled();
    expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
    expect(await screen.findByText('保存成功')).toBeVisible();
    expect(toastOf('保存成功')).toHaveAttribute('role', 'status');

    fireEvent.click(button('关闭提示'));
    fireEvent.click(button('自定义'));
    expect(customMinutes()).toHaveValue('15');
    fireEvent.click(button('确认'));
    expect(await screen.findByText('保存成功')).toBeVisible();
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 900 } });

    fireEvent.click(button('自定义'));
    fireEvent.change(customMinutes(), { target: { value: '61' } });
    expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
    fireEvent.click(button('确认'));
    expect(screen.getByRole('alert')).toHaveTextContent('1–60 之间的整数');
    expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
  });

  it('keeps a failed custom duration for retry and only confirms the successful retry', async () => {
    const fetch = await openSettings(undefined, { more: true });
    fireEvent.click(button('自定义'));
    fetch.mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    fireEvent.change(customMinutes(), { target: { value: '12' } });
    fireEvent.click(button('确认'));
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败');
    expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
    expect(customMinutes()).toHaveValue('12');
    fireEvent.click(button('确认'));
    expect(await screen.findByText('保存成功')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('12 分钟')).toBeVisible();
    const patch = { settings: { autoPopupAfterSeconds: 720 } };
    expectPatches(fetch, patch, patch);
  });

  it('rejects invalid custom timing and accepts both contract endpoints', async () => {
    const fetch = await openSettings(undefined, { more: true });
    fireEvent.click(button('自定义'));
    for (const minutes of ['', '0', '61', '1.5']) {
      fireEvent.change(customMinutes(), { target: { value: minutes } });
      fireEvent.click(button('确认'));
      expect(screen.getByRole('alert')).toHaveTextContent('1–60 之间的整数');
    }
    expectPatches(fetch);
    for (const minutes of ['1', '60']) {
      fireEvent.click(button('自定义'));
      fireEvent.change(customMinutes(), { target: { value: minutes } });
      fireEvent.click(button('确认'));
      expect(await screen.findByText(`${minutes} 分钟`)).toBeVisible();
    }
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 60 } }, { settings: { autoPopupAfterSeconds: 3600 } });
  });

  it('shows an older value that is not whole minutes in seconds and leaves the minute field empty', async () => {
    await openSettings({ ...defaultSettings, settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 20 } }, { more: true });
    expect(screen.getByText('20 秒')).toBeVisible();
    expect(button('自定义')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button('自定义'));
    expect(customMinutes()).toHaveValue('');
    for (const name of ['不提醒', '5 分钟', '10 分钟', '20 分钟']) expect(button(name)).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([1, 20])('bounds the candidate stepper at %d and PATCHes the exact limit leaf', async (limit) => {
    const fetch = await openSettings({ ...defaultSettings, settings: { ...defaultSettings.settings, candidateLimit: limit } },
      { more: true });
    const lower = button('减少每组菜品上限');
    const higher = button('增加每组菜品上限');
    expect(limit === 1 ? lower : higher).toBeDisabled();
    const next = limit === 1 ? 2 : 19;
    fireEvent.click(limit === 1 ? higher : lower);
    await waitFor(() => expect(currentLimit()).toHaveTextContent(String(next)));
    expectPatches(fetch, { settings: { candidateLimit: next } });
  });

  it.each([1, 10])('bounds the group stepper at %d and PATCHes groupLimit', async (limit) => {
    const fetch = await openSettings({ ...defaultSettings, settings: { ...defaultSettings.settings, groupLimit: limit } },
      { more: true });
    const lower = button('减少分组数量上限');
    const higher = button('增加分组数量上限');
    expect(limit === 1 ? lower : higher).toBeDisabled();
    const next = limit === 1 ? 2 : 9;
    fireEvent.click(limit === 1 ? higher : lower);
    await waitFor(() => expect(screen.getByLabelText('当前分组数量上限')).toHaveTextContent(String(next)));
    expectPatches(fetch, { settings: { groupLimit: next } });
  });

  it('PATCHes the random switch and each consent as separate Boolean leaves', async () => {
    const fetch = await openSettings(undefined, { more: true });
    for (const name of ['显示“随机选一组”按钮', '历史记录', '饮食偏好']) {
      const input = toggle(name);
      const previous = (input as HTMLInputElement).checked;
      fireEvent.click(input);
      await waitFor(() => expect((input as HTMLInputElement).checked).toBe(!previous));
    }
    expect(region('数据授权').queryByText('常点店铺优先推荐')).not.toBeInTheDocument();
    fireEvent.click(toggle('历史记录'));
    await waitFor(() => expect(toggle('历史记录')).not.toBeChecked());
    expectPatches(fetch,
      { settings: { showRandom: false } }, { consents: { history: true } }, { consents: { taste: true } },
      { consents: { history: false } },
    );
  });

  it('keeps enabled controls locked during a write and then adopts the complete server response', async () => {
    const fetch = await openSettings(undefined, { more: true });
    let finish!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('5 分钟'));
    expect(button('不提醒')).toHaveAttribute('aria-pressed', 'true');
    expect(button('20 分钟')).toBeDisabled();
    expect(slider('清淡')).toBeDisabled();
    fireEvent.click(button('20 分钟'));
    fireEvent.click(button('增加每组菜品上限'));
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 300 } });

    await act(async () => finish(Response.json({ data: {
      ...withPrefs({ tasteWeights: { 清淡: 0 } }),
      settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 600, candidateLimit: 9 },
    } })));
    expect(button('10 分钟')).toHaveAttribute('aria-pressed', 'true');
    expect(button('20 分钟')).toBeEnabled();
    expect(currentLimit()).toHaveTextContent('9');
    expect(slider('清淡')).toHaveAttribute('aria-valuetext', '减少推荐，0');
  });

  it('snaps a slider back to the saved value when saving fails, then permits a retry', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    fetch.mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    await drag('甜口', 20);
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败。服务正忙');
    expect(slider('甜口')).toHaveValue('50');
    expect(word('甜口')).toHaveAccessibleDescription('默认强度');
    expect(screen.queryByText('已保存。')).not.toBeInTheDocument();

    await drag('甜口', 20);
    await waitFor(() => expect(slider('甜口')).toHaveValue('20'));
    expectPatches(fetch, { preferences: { tasteWeights: { 甜口: 20 } } }, { preferences: { tasteWeights: { 甜口: 20 } } });
  });

  it('says nothing when an automatic save succeeds, and reports a failure in a floating toast that the next save clears', async () => {
    const fetch = await openSettings();
    fetch.mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    fireEvent.click(toggle('历史记录'));
    const toast = await waitFor(() => {
      const found = toastOf('保存失败。服务正忙，请稍后重试。');
      expect(found).not.toBeNull();
      return found;
    });
    expect(toast).toHaveAttribute('role', 'alert');
    expect(toast?.closest('.card')).toBeNull();
    expect(toast?.closest('fieldset')).toBeNull();
    expect(toast?.closest('.page-content')).toBeNull();
    fireEvent.click(toggle('历史记录'));
    await waitFor(() => expect(toggle('历史记录')).toBeChecked());
    expect(document.querySelector('.toast')).toBeNull();
  });

  it('shows two consent switches without explanatory copy, and only preferences under more settings', async () => {
    await openSettings();
    const sources = region('数据授权');
    expect(sources.getAllByRole('switch')).toHaveLength(2);
    expect(sources.queryByRole('switch', { name: '健康目标' })).not.toBeInTheDocument();
    expect(sources.queryByRole('textbox')).not.toBeInTheDocument();
    expect(sources.queryByText(/不参与推荐|暂未用于推荐|关闭不会删除数据|关闭授权后，已有数据仍将保留/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '管理历史记录' })).not.toBeInTheDocument();

    fireEvent.click(moreToggle());
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent))
      .toEqual(['我的饮食画像', '调整推荐偏好', '“帮我选”提醒时间', '推荐菜品数量', '候选每组菜品上限', '分组数量上限']);
    expect(toggle('显示“随机选一组”按钮')).toBeVisible();
    expect(screen.queryByText(/候选保留|规则暂未配置|清空/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /清空/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.queryByText(/优惠券|下单|支付|演示工具|重置演示|模拟进入/)).not.toBeInTheDocument();
  });

  it('links the history source to the records page when the shell provides one', async () => {
    mockSettings();
    const onOpenRecords = vi.fn();
    render(<SettingsPage onOpenRecords={onOpenRecords} />);
    fireEvent.click(await screen.findByRole('button', { name: '管理历史记录' }));
    expect(onOpenRecords).toHaveBeenCalledOnce();
  });

  it('points out unauthorized tastes beside the sliders and grants taste consent with one PATCH', async () => {
    const fetch = await openSettings(withPrefs({ tasteWeights: { 清淡: 100 } }));
    const tastes = region('饮食偏好');
    expect(tastes.getByText('手动设置的偏好暂未用于推荐')).toBeVisible();

    fireEvent.click(tastes.getByRole('button', { name: '开启授权' }));
    await waitFor(() => expect(toggle('饮食偏好')).toBeChecked());
    expect(tastes.queryByText('手动设置的偏好暂未用于推荐')).not.toBeInTheDocument();
    expectPatches(fetch, { consents: { taste: true } });
  });

  it('hides the consent hint while taste consent is on and shows it again after turning it off', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    expect(screen.queryByText('手动设置的偏好暂未用于推荐')).not.toBeInTheDocument();

    fireEvent.click(toggle('饮食偏好'));
    expect(await screen.findByText('手动设置的偏好暂未用于推荐')).toBeVisible();
    expectPatches(fetch, { consents: { taste: false } });
  });

  it('previews the blend, explains authorized meals and adds a discovered preference only on request', async () => {
    const fetch = await openSettings({
      ...withPrefs({ tasteWeights: { 海鲜: 80, 松露: 100 } }, { taste: true, history: true }),
      derived: { historyRecordCount: 4, historyDeltas: { 海鲜: 15, 芝士: 12 },
        effectiveWeights: { 海鲜: 86, 芝士: 62, 松露: 100 }, suggestions: ['芝士'], unmatched: ['松露'],
        sources: { 芝士: ['奶酪堡', '芝士焗饭'], 海鲜: ['鲜虾饭'] } },
    });
    expect(screen.getByText('已结合 4 次点餐记录')).toBeVisible();
    expect(slider('海鲜')).toHaveAttribute('aria-valuetext', '增加推荐，80');
    expect(screen.queryByText(/记录 [+-]/)).not.toBeInTheDocument();
    expect(screen.getByText(/暂未找到与“松露”/)).toBeVisible();
    expect(size('海鲜')).toBeCloseTo(19 + 36 * .22);
    expect(word('海鲜').style.getPropertyValue('--weight')).toBe('86%');
    expect(size('芝士')).toBeCloseTo(19 + 12 * .22);
    expect(word('松露')).toHaveAccessibleDescription('暂未匹配到菜品');
    expect(word('松露').style.getPropertyValue('--weight')).toBe('50%');
    expect(screen.queryByRole('slider', { name: '芝士的推荐强度' })).not.toBeInTheDocument();
    fireEvent.click(button('查看芝士偏好来源'));
    expect(screen.getByText(/近期点过：奶酪堡、芝士焗饭/)).toBeVisible();
    fireEvent.click(word('海鲜'));
    expect(screen.getByText(/近期点过：鲜虾饭/)).toBeVisible();
    expectPatches(fetch);
    fireEvent.click(button('添加偏好 芝士'));
    await waitFor(() => expect(slider('芝士')).toHaveValue('80'));
    expectPatches(fetch, { preferences: { tasteWeights: { 海鲜: 80, 松露: 100, 芝士: 80 } } });
  });

  it('does not surface private suggestions or sources without consent and keeps individual custom words', async () => {
    await openSettings({ ...withPrefs({ tasteWeights: { 芝士: 90, 爆炒: 80, 清淡: 70, 番茄: 68, 鸡肉: 60, 牛肉: 57, 生煎: 55 } }, { taste: true }),
      derived: { historyRecordCount: 2, historyDeltas: { 芝士: 15 }, effectiveWeights: {},
        sources: { 芝士: ['私人记录'] }, suggestions: ['麻辣'] } });
    expect(words()).toHaveLength(11);
    expect(words()).toEqual(expect.arrayContaining(['牛肉', '生煎']));
    fireEvent.click(button('查看芝士偏好来源'));
    expect(screen.queryByText(/私人记录|近期记录|次点餐记录/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '添加偏好 麻辣' })).not.toBeInTheDocument();
  });
});

describe('first manual preference consent offer', () => {
  it('saves first, then enables only the taste permission on explicit confirmation', async () => {
    const fetch = await openSettings();
    fireEvent.change(slider('家常'), { target: { value: '90' } });
    expect(screen.queryByText('用于推荐')).toBeNull();
    fireEvent.pointerUp(slider('家常'));
    const enable = await screen.findByRole('button', { name: '用于推荐' });
    expectPatches(fetch, { preferences: { tasteWeights: { 家常: 90 } } });
    expect(toggle('饮食偏好')).not.toBeChecked();
    expect(toggle('历史记录')).not.toBeChecked();
    fireEvent.click(enable);
    expect(await screen.findByText('已启用饮食偏好')).toBeVisible();
    expect(toggle('饮食偏好')).toBeChecked();
    expect(toggle('历史记录')).not.toBeChecked();
    expectPatches(fetch, { preferences: { tasteWeights: { 家常: 90 } } }, { consents: { taste: true } });
  });

  it('allows dismissing a first custom addition and does not nag again on the same account', async () => {
    const fetch = mockSettings();
    const view = render(<SettingsPage accountId="first-test" />);
    const input = await screen.findByRole('textbox', { name: '添加偏好' });
    fireEvent.change(input, { target: { value: '芝士' } });
    fireEvent.click(button('添加偏好'));
    fireEvent.click(await screen.findByRole('button', { name: '关闭提示' }));
    expect(toggle('饮食偏好')).not.toBeChecked();
    expectPatches(fetch, { preferences: { tasteWeights: { 芝士: 80 } } });
    view.unmount();
    const again = render(<SettingsPage accountId="first-test" />);
    await screen.findByRole('heading', { name: '饮食偏好' });
    await drag('芝士', 65);
    expect(screen.queryByText('用于推荐')).toBeNull();
    again.unmount();
    mockSettings();
    render(<SettingsPage accountId="second-test" />);
    await screen.findByRole('heading', { name: '饮食偏好' });
    await drag('清淡', 10);
    expect(await screen.findByText('用于推荐')).toBeVisible();
    localStorage.removeItem('wte:taste-offer:first-test');
    localStorage.removeItem('wte:taste-offer:second-test');
  });

  it('does not consume the offer on a failed save or show it after an explicit opt-out', async () => {
    const fetch = await openSettings();
    fetch.mockResolvedValueOnce(errorResponse(503, 'INTERNAL_ERROR', '稍后重试'));
    await drag('甜口', 85);
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败');
    expect(screen.queryByText('用于推荐')).toBeNull();
    await drag('甜口', 85);
    expect(await screen.findByText('用于推荐')).toBeVisible();
    fireEvent.click(button('用于推荐'));
    await waitFor(() => expect(toggle('饮食偏好')).toBeChecked());
    fireEvent.click(toggle('饮食偏好'));
    await waitFor(() => expect(toggle('饮食偏好')).not.toBeChecked());
    await drag('甜口', 25);
    expect(screen.queryByText('用于推荐')).toBeNull();
  });
});
