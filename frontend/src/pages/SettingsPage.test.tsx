import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SettingsDTO, SettingsPatchInput } from '../api';
import { defaultSettings } from '../test/settingsFixture';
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
  await screen.findByRole('heading', { name: '口味偏好' });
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
const currentLimit = () => screen.getByLabelText('当前候选上限');
const customSeconds = () => screen.getByRole('textbox', { name: '自定义秒数' });
const region = (name: string) => within(screen.getByRole('region', { name }));
const moreToggle = () => screen.getByRole('button', { name: /^更多设置/ });
const slider = (tag: string) => screen.getByRole('slider', { name: `${tag}的推荐强度` });
const donut = () => screen.getByRole('img', { name: /^口味偏好分布/ });
const legend = () => within(screen.getByRole('list', { name: '各口味占比' })).getAllByRole('listitem').map((item) => item.textContent);
const consentDesc = (title: string) => region('数据授权').getByText((_, node) =>
  node?.matches('.setting-desc') === true && node.closest('.setting-row')?.textContent?.startsWith(title) === true);

/** Drag a slider and let go: one PATCH per release. */
async function drag(tag: string, weight: number) {
  fireEvent.change(slider(tag), { target: { value: String(weight) } });
  fireEvent.pointerUp(slider(tag));
  await waitFor(() => expect(slider(tag)).toBeEnabled());
}
const toastOf = (text: string) => screen.getByText(text).closest('.toast');

describe('SettingsPage', () => {
  it('loads contract defaults from GET: an even donut, default sliders, consents below, more settings folded', async () => {
    const fetch = mockSettings();
    render(<SettingsPage />);

    expect(screen.getByRole('status')).toHaveTextContent('正在加载设置');
    expect(await screen.findByRole('heading', { name: '口味偏好' })).toBeVisible();
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/me/settings', { method: 'GET', credentials: 'include' }]]);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
      .toEqual(['口味偏好', '数据授权', expect.stringMatching(/^更多设置/)]);
    for (const tag of ['清淡', '香辣', '酸辣', '重口', '健康', '甜口']) {
      expect(slider(tag)).toHaveValue('50');
      expect(slider(tag)).toHaveAttribute('aria-valuetext', '默认强度，50');
    }
    expect(donut()).toHaveAccessibleName('口味偏好分布：清淡 17%，香辣 17%，酸辣 17%，重口 17%，健康 17%，甜口 17%');
    expect(screen.getByText('均衡')).toBeVisible();
    expect(toggle('口味偏好')).not.toBeChecked();
    expect(toggle('历史记录')).not.toBeChecked();
    expect(toggle('健康目标')).not.toBeChecked();
    expect(consentDesc('口味偏好')).toHaveTextContent('已关闭，暂不参与推荐');
    expect(consentDesc('历史记录')).toHaveTextContent('已关闭，暂不参与推荐');
    expect(screen.queryByText(/忌口|不吃/)).not.toBeInTheDocument();
    expect(screen.getByText('改动即时保存')).toBeVisible();

    expect(moreToggle()).toHaveAttribute('aria-expanded', 'false');
    expect(moreToggle()).toHaveTextContent('自动弹出 不自动 · 候选上限 5');
    expect(screen.queryByRole('switch', { name: '显示随机挑选按钮' })).not.toBeInTheDocument();
    fireEvent.click(moreToggle());
    expect(button('不自动')).toHaveAttribute('aria-pressed', 'true');
    expect(currentLimit()).toHaveTextContent('5');
    expect(toggle('显示随机挑选按钮')).toBeChecked();
    expect(customSeconds()).toHaveAccessibleDescription('10–3600 秒');
    expect(screen.queryByRole('group', { name: '每次推荐店数' })).not.toBeInTheDocument();
  });

  it('shows a load error and retries the real GET rather than applying client defaults', async () => {
    const fetch = mockSettings({
      ...withPrefs({ tasteWeights: { 清淡: 100, 香辣: 0 } }),
      settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 73 },
    }).mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    render(<SettingsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('加载设置失败');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(button('重试加载'));
    expect(await screen.findByRole('slider', { name: '清淡的推荐强度' })).toBeVisible();
    expect(slider('清淡')).toHaveAttribute('aria-valuetext', '增加推荐，100');
    expect(slider('香辣')).toHaveAttribute('aria-valuetext', '减少推荐，0');
    expect(legend()).toContain('香辣0%');
    expect(moreToggle()).toHaveTextContent('自动弹出 73 秒');
    fireEvent.click(moreToggle());
    expect(customSeconds()).toHaveValue('73');
    expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  });

  it('redraws the donut while dragging and saves the whole weight map once on release', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    fireEvent.change(slider('清淡'), { target: { value: '100' } });
    expect(slider('清淡')).toHaveAttribute('aria-valuetext', '增加推荐，100');
    expect(donut()).toHaveAccessibleName(expect.stringContaining('清淡 29%'));
    expect(screen.getByText('29%', { selector: 'b' })).toBeVisible();
    expectPatches(fetch);

    fireEvent.change(slider('清淡'), { target: { value: '90' } });
    slider('清淡').focus();
    fireEvent.pointerUp(slider('清淡'));
    await waitFor(() => expect(slider('清淡')).toBeEnabled());
    await waitFor(() => expect(slider('清淡')).toHaveFocus());
    await drag('香辣', 20);
    expect(slider('香辣')).toHaveAttribute('aria-valuetext', '减少推荐，20');
    await drag('清淡', 50);
    expect(slider('清淡')).toHaveValue('50');
    expectPatches(fetch,
      { preferences: { tasteWeights: { 清淡: 90 } } },
      { preferences: { tasteWeights: { 清淡: 90, 香辣: 20 } } },
      { preferences: { tasteWeights: { 香辣: 20 } } },
    );
  });

  it('ranks slices by saved weight in one hue: a dragged slice stays in place until saved, then moves up', async () => {
    await openSettings(withPrefs({}, { taste: true }));
    const order = () => legend().map((text) => text?.replace(/\d+%$/, ''));
    const slices = () => [...donut().querySelectorAll('.taste-donut-slice')]
      .map((slice) => [slice.textContent, slice.getAttribute('stroke')]);
    expect(order()).toEqual(['清淡', '香辣', '酸辣', '重口', '健康', '甜口']);

    fireEvent.change(slider('甜口'), { target: { value: '100' } });
    expect(order()).toEqual(['清淡', '香辣', '酸辣', '重口', '健康', '甜口']);
    expect(slices().at(-1)).toEqual(['甜口 29%', '#febeaa']);

    fireEvent.pointerUp(slider('甜口'));
    await waitFor(() => expect(order()).toEqual(['甜口', '清淡', '香辣', '酸辣', '重口', '健康']));
    expect(slices()[0]).toEqual(['甜口 29%', '#a13302']);
    expect(slices()[1]).toEqual(['清淡 14%', '#c44003']);
  });

  it('moves freely by the pointer, and settles on the default only when a drag passes near the middle', async () => {
    const fetch = await openSettings();
    fireEvent.pointerDown(slider('酸辣'));
    fireEvent.change(slider('酸辣'), { target: { value: '63' } });
    expect(slider('酸辣')).toHaveAttribute('aria-valuetext', '增加推荐，63');
    fireEvent.change(slider('酸辣'), { target: { value: '47' } });
    expect(slider('酸辣')).toHaveAttribute('aria-valuetext', '默认强度，50');
    fireEvent.change(slider('酸辣'), { target: { value: '46' } });
    expect(slider('酸辣')).toHaveAttribute('aria-valuetext', '减少推荐，46');
    fireEvent.pointerUp(slider('酸辣'));
    await waitFor(() => expect(slider('酸辣')).toBeEnabled());

    // Without a drag (assistive technology setting the value) there is no detent.
    fireEvent.change(slider('重口'), { target: { value: '52' } });
    expect(slider('重口')).toHaveAttribute('aria-valuetext', '增加推荐，52');
    expect(slider('重口')).toHaveAttribute('step', '1');
    await waitFor(() => expectPatches(fetch,
      { preferences: { tasteWeights: { 酸辣: 46 } } },
      { preferences: { tasteWeights: { 酸辣: 46, 重口: 52 } } },
    ), { timeout: 2000 });
  });

  it('moves by 5 per arrow key, clamps at the ends, and saves after a short pause instead of on every key', async () => {
    const fetch = await openSettings();
    fireEvent.keyDown(slider('健康'), { key: 'ArrowRight' });
    fireEvent.keyDown(slider('健康'), { key: 'ArrowUp' });
    expect(slider('健康')).toHaveAttribute('aria-valuetext', '增加推荐，60');
    expectPatches(fetch);
    await waitFor(() => expectPatches(fetch, { preferences: { tasteWeights: { 健康: 60 } } }), { timeout: 2000 });
    await waitFor(() => expect(slider('甜口')).toBeEnabled());

    for (let press = 0; press < 12; press += 1) fireEvent.keyDown(slider('甜口'), { key: 'ArrowLeft' });
    expect(slider('甜口')).toHaveAttribute('aria-valuetext', '减少推荐，0');
    await waitFor(() => expectPatches(fetch,
      { preferences: { tasteWeights: { 健康: 60 } } },
      { preferences: { tasteWeights: { 健康: 60, 甜口: 0 } } },
    ), { timeout: 2000 });
  });

  it('adds a trimmed custom taste at 增加推荐, folds it into 其他, and removes it', async () => {
    const fetch = await openSettings();
    const input = screen.getByRole('textbox', { name: '添加口味' });
    fireEvent.change(input, { target: { value: '  麻辣  ' } });
    fireEvent.click(button('添加口味'));
    expect(await screen.findByRole('slider', { name: '麻辣的推荐强度' })).toHaveValue('80');
    expect(input).toHaveValue('');
    expect(legend()).toContain('其他21%');

    await drag('麻辣', 50);
    expect(slider('麻辣')).toHaveValue('50');
    fireEvent.click(button('移除口味 麻辣'));
    await waitFor(() => expect(screen.queryByRole('slider', { name: '麻辣的推荐强度' })).not.toBeInTheDocument());
    expect(legend()).not.toContain(expect.stringMatching(/^其他/));
    expectPatches(fetch,
      { preferences: { tasteWeights: { 麻辣: 80 } } },
      { preferences: { tasteWeights: { 麻辣: 50 } } },
      { preferences: { tasteWeights: {} } },
    );
  });

  it('rejects blank, overlong, listed and 21st tastes without calling PATCH', async () => {
    const tasteWeights = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`口味${i}`, 80]));
    const fetch = await openSettings(withPrefs({ tasteWeights }));
    const input = screen.getByRole('textbox', { name: '添加口味' });
    for (const [value, message] of [
      ['   ', '请输入内容'], ['长'.repeat(33), '最多 32 个字符'], [' 香辣 ', '已经在列表里'], ['口味3', '已经在列表里'], ['新口味', '最多调节 20 个口味'],
    ]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.click(button('添加口味'));
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
    }
    expectPatches(fetch);
  });

  it('PATCHes both preset and custom popup values including null', async () => {
    const fetch = await openSettings(undefined, { more: true });
    for (const name of ['20 秒', '1 分钟', '3 分钟']) {
      fireEvent.click(button(name));
      await waitFor(() => expect(button(name)).toHaveAttribute('aria-pressed', 'true'));
    }
    fireEvent.change(customSeconds(), { target: { value: ' 125 ' } });
    fireEvent.click(button('保存秒数'));
    await waitFor(() => expect(customSeconds()).toHaveValue('125'));
    expect(moreToggle()).toHaveTextContent('自动弹出 125 秒');
    fireEvent.click(button('不自动'));
    await waitFor(() => expect(button('不自动')).toHaveAttribute('aria-pressed', 'true'));
    expectPatches(fetch,
      { settings: { autoPopupAfterSeconds: 20 } }, { settings: { autoPopupAfterSeconds: 60 } },
      { settings: { autoPopupAfterSeconds: 180 } }, { settings: { autoPopupAfterSeconds: 125 } },
      { settings: { autoPopupAfterSeconds: null } },
    );
  });

  it('rejects invalid custom timing and accepts both contract endpoints', async () => {
    const fetch = await openSettings(undefined, { more: true });
    for (const seconds of ['', '9', '3601', '10.5']) {
      fireEvent.change(customSeconds(), { target: { value: seconds } });
      fireEvent.click(button('保存秒数'));
      expect(screen.getByRole('alert')).toHaveTextContent('10 到 3600 之间的整数');
    }
    expectPatches(fetch);
    for (const seconds of ['10', '3600']) {
      fireEvent.change(customSeconds(), { target: { value: seconds } });
      fireEvent.click(button('保存秒数'));
      await screen.findByText('已保存。');
      expect(customSeconds()).toHaveValue(seconds);
    }
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 10 } }, { settings: { autoPopupAfterSeconds: 3600 } });
  });

  it.each([1, 20])('bounds the candidate stepper at %d and PATCHes the exact limit leaf', async (limit) => {
    const fetch = await openSettings({ ...defaultSettings, settings: { ...defaultSettings.settings, candidateLimit: limit } },
      { more: true });
    const lower = button('减少候选上限');
    const higher = button('增加候选上限');
    expect(screen.getByText('降低上限不会删除已有候选')).toBeVisible();
    expect(limit === 1 ? lower : higher).toBeDisabled();
    const next = limit === 1 ? 2 : 19;
    fireEvent.click(limit === 1 ? higher : lower);
    await waitFor(() => expect(currentLimit()).toHaveTextContent(String(next)));
    expect(moreToggle()).toHaveTextContent(`候选上限 ${next}`);
    expectPatches(fetch, { settings: { candidateLimit: next } });
  });

  it('PATCHes the random switch and each consent as separate Boolean leaves', async () => {
    const fetch = await openSettings(undefined, { more: true });
    const history = consentDesc('历史记录');
    expect(history).toHaveTextContent('已关闭，暂不参与推荐');
    for (const name of ['显示随机挑选按钮', '历史记录', '口味偏好', '健康目标']) {
      const input = toggle(name);
      const previous = (input as HTMLInputElement).checked;
      fireEvent.click(input);
      await waitFor(() => expect((input as HTMLInputElement).checked).toBe(!previous));
    }
    expect(history).toHaveTextContent('常点的店会优先推荐');
    fireEvent.click(toggle('历史记录'));
    await waitFor(() => expect(toggle('历史记录')).not.toBeChecked());
    expectPatches(fetch,
      { settings: { showRandom: false } }, { consents: { history: true } }, { consents: { taste: true } },
      { consents: { healthGoal: true } }, { consents: { history: false } },
    );
  });

  it('keeps enabled controls locked during a write and then adopts the complete server response', async () => {
    const fetch = await openSettings(undefined, { more: true });
    let finish!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('20 秒'));
    expect(button('不自动')).toHaveAttribute('aria-pressed', 'true');
    expect(button('3 分钟')).toBeDisabled();
    expect(slider('清淡')).toBeDisabled();
    fireEvent.click(button('3 分钟'));
    fireEvent.click(button('增加候选上限'));
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 20 } });

    await act(async () => finish(Response.json({ data: {
      ...withPrefs({ tasteWeights: { 清淡: 0 } }),
      settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 60, candidateLimit: 9 },
    } })));
    expect(button('1 分钟')).toHaveAttribute('aria-pressed', 'true');
    expect(button('3 分钟')).toBeEnabled();
    expect(currentLimit()).toHaveTextContent('9');
    expect(slider('清淡')).toHaveAttribute('aria-valuetext', '减少推荐，0');
  });

  it('snaps a slider back to the saved value when saving fails, then permits a retry', async () => {
    const fetch = await openSettings();
    fetch.mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    await drag('甜口', 20);
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败。服务正忙');
    expect(slider('甜口')).toHaveValue('50');
    expect(screen.queryByText('已保存。')).not.toBeInTheDocument();

    await drag('甜口', 20);
    await waitFor(() => expect(slider('甜口')).toHaveValue('20'));
    expectPatches(fetch, { preferences: { tasteWeights: { 甜口: 20 } } }, { preferences: { tasteWeights: { 甜口: 20 } } });
  });

  it('reports save feedback through a floating toast outside the cards and the fieldset', async () => {
    await openSettings();
    fireEvent.click(toggle('历史记录'));
    const toast = await waitFor(() => {
      const found = toastOf('已保存。');
      expect(found).not.toBeNull();
      return found;
    });
    expect(toast).toHaveAttribute('role', 'status');
    expect(toast?.closest('.card')).toBeNull();
    expect(toast?.closest('fieldset')).toBeNull();
    expect(toast?.closest('.page-content')).toBeNull();
  });

  it('shows exactly three consents with their sources, the retention placeholder and no extra tools', async () => {
    await openSettings();
    const sources = region('数据授权');
    expect(sources.getAllByRole('switch')).toHaveLength(3);
    expect(sources.queryByRole('textbox')).not.toBeInTheDocument();
    expect(sources.getByText('暂未用于推荐')).toBeVisible();
    expect(sources.getByText('关闭后不删除数据，仅停止用于推荐')).toBeVisible();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '去记录页修正' })).not.toBeInTheDocument();

    fireEvent.click(moreToggle());
    const retention = screen.getByRole('button', { name: '候选保留策略：规则暂未配置' });
    expect(retention).toBeDisabled();
    expect(retention).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    expect(screen.queryByText(/优惠券|下单|支付|演示工具|重置演示|模拟进入/)).not.toBeInTheDocument();
  });

  it('links the history source to the records page when the shell provides one', async () => {
    mockSettings();
    const onOpenRecords = vi.fn();
    render(<SettingsPage onOpenRecords={onOpenRecords} />);
    fireEvent.click(await screen.findByRole('button', { name: '去记录页修正' }));
    expect(onOpenRecords).toHaveBeenCalledOnce();
  });

  it('asks for confirmation, then calls the bodyless DELETE once while pending and reports success only after 204', async () => {
    const fetch = await openSettings(undefined, { more: true });
    const deletes = () => fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE');

    fireEvent.click(button('清空当前候选'));
    expect(deletes()).toHaveLength(0);
    expect(screen.getByText('确定清空当前候选？')).toBeVisible();

    let finish!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const confirm = button('确认清空');
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(deletes()).toStrictEqual([['/api/v1/candidates', { method: 'DELETE', credentials: 'include' }]]);
    expect(screen.queryByText('当前候选已清空。')).not.toBeInTheDocument();

    await act(async () => finish(new Response(null, { status: 204 })));
    expect(screen.getByText('当前候选已清空。')).toBeVisible();
    expect(button('清空当前候选')).toBeEnabled();
    expect(screen.queryByText('确定清空当前候选？')).not.toBeInTheDocument();
  });

  it('lets the user back out of clearing without calling the API', async () => {
    const fetch = await openSettings(undefined, { more: true });
    fireEvent.click(button('清空当前候选'));
    fireEvent.click(button('取消'));
    expect(screen.queryByText('确定清空当前候选？')).not.toBeInTheDocument();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(0);
  });

  it.each([
    [404, 'NOT_FOUND', '清空接口暂不可用'],
    [503, 'DATABASE_BUSY', '服务正忙'],
  ])('does not fake clearance when the API returns %d', async (status, code, message) => {
    const fetch = await openSettings(undefined, { more: true });
    fireEvent.click(button('清空当前候选'));
    fetch.mockResolvedValueOnce(errorResponse(status, code, 'Contract error.'));
    fireEvent.click(button('确认清空'));
    expect(await screen.findByRole('alert')).toHaveTextContent(`清空失败。${message}`);
    expect(screen.queryByText('当前候选已清空。')).not.toBeInTheDocument();
    expect(button('确认清空')).toBeEnabled();
  });

  it('points out unauthorized tastes beside the sliders and grants taste consent with one PATCH', async () => {
    const fetch = await openSettings(withPrefs({ tasteWeights: { 清淡: 100 } }));
    const tastes = region('口味偏好');
    expect(tastes.getByText('推荐暂不使用你的口味偏好')).toBeVisible();

    fireEvent.click(tastes.getByRole('button', { name: '开启授权' }));
    await waitFor(() => expect(toggle('口味偏好')).toBeChecked());
    expect(tastes.queryByText('推荐暂不使用你的口味偏好')).not.toBeInTheDocument();
    expect(consentDesc('口味偏好')).toHaveTextContent('推荐按上面的口味偏好排序');
    expectPatches(fetch, { consents: { taste: true } });
  });

  it('hides the consent hint while taste consent is on and shows it again after turning it off', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    expect(screen.queryByText('推荐暂不使用你的口味偏好')).not.toBeInTheDocument();

    fireEvent.click(toggle('口味偏好'));
    expect(await screen.findByText('推荐暂不使用你的口味偏好')).toBeVisible();
    expectPatches(fetch, { consents: { taste: false } });
  });
});
