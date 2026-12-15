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

async function openSettings(initial?: SettingsDTO) {
  const fetch = mockSettings(initial);
  render(<SettingsPage />);
  await screen.findByRole('heading', { name: '数据授权' });
  return fetch;
}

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
const overviewChips = () => within(screen.getByRole('list', { name: '偏好摘要' }));
const toastOf = (text: string) => screen.getByText(text).closest('.toast');

describe('SettingsPage', () => {
  it('loads contract defaults from GET and renders accessible controls', async () => {
    const fetch = mockSettings();
    render(<SettingsPage />);

    expect(screen.getByRole('status')).toHaveTextContent('正在加载设置');
    expect(await screen.findByRole('heading', { name: '长期口味与忌口' })).toBeVisible();
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/me/settings', { method: 'GET', credentials: 'include' }]]);
    expect(button('清淡')).toHaveAttribute('aria-pressed', 'false');
    expect(button('香菜')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('group', { name: '每次推荐店数' })).not.toBeInTheDocument();
    expect(button('不自动')).toHaveAttribute('aria-pressed', 'true');
    expect(currentLimit()).toHaveTextContent('5');
    expect(toggle('显示随机挑选按钮')).toBeChecked();
    expect(toggle('历史记录用于推荐')).not.toBeChecked();
    expect(toggle('口味偏好与忌口用于推荐')).not.toBeChecked();
    expect(toggle('近期饮食／健康目标授权')).not.toBeChecked();

    expect(screen.getByText('改动即时保存')).toBeVisible();
    expect(customSeconds()).toHaveAccessibleDescription('10–3600 秒');
    expect(overviewChips().getAllByRole('listitem').map((chip) => chip.textContent))
      .toEqual(['口味 0', '忌口 0', '授权 0/3']);
  });

  it('shows a load error and retries the real GET rather than applying client defaults', async () => {
    const fetch = mockSettings({
      ...defaultSettings,
      preferences: { tasteTags: ['清淡'], avoidTags: ['奶制品'] },
      settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 73 },
    }).mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    render(<SettingsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('加载设置失败');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(button('重试加载'));
    expect(await screen.findByRole('button', { name: '移除标签 奶制品' })).toBeVisible();
    expect(button('清淡')).toHaveAttribute('aria-pressed', 'true');
    expect(customSeconds()).toHaveValue('73');
    expect(overviewChips().getByText('授权')).toHaveTextContent('授权 0/3');
    expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  });

  it('toggles presets in each group with complete arrays and only the changed preference leaf', async () => {
    const fetch = await openSettings({ ...defaultSettings, preferences: { tasteTags: ['酸辣'], avoidTags: ['海鲜'] } });
    for (const tag of ['清淡', '香菜', '酸辣', '海鲜']) {
      const preset = button(tag);
      const next = preset.getAttribute('aria-pressed') === 'true' ? 'false' : 'true';
      fireEvent.click(preset);
      await waitFor(() => expect(preset).toHaveAttribute('aria-pressed', next));
    }
    expectPatches(fetch,
      { preferences: { tasteTags: ['酸辣', '清淡'] } },
      { preferences: { avoidTags: ['海鲜', '香菜'] } },
      { preferences: { tasteTags: ['清淡'] } },
      { preferences: { avoidTags: ['香菜'] } },
    );
    expect(overviewChips().getByText('口味')).toHaveTextContent('口味 1');
    expect(overviewChips().getByText('忌口')).toHaveTextContent('忌口 1');
  });

  it.each(['口味', '忌口'] as const)('adds trimmed custom %s and removes it with an empty replacement array', async (group) => {
    const fetch = await openSettings();
    const input = screen.getByRole('textbox', { name: `自定义${group}` });
    expect(input).toHaveAttribute('placeholder', `添加自定义${group}`);
    const field = group === '口味' ? 'tasteTags' : 'avoidTags';
    fireEvent.change(input, { target: { value: '  芝麻  ' } });
    fireEvent.click(button(`添加${group}`));
    fireEvent.click(await screen.findByRole('button', { name: '移除标签 芝麻' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '移除标签 芝麻' })).not.toBeInTheDocument());
    expect(input).toHaveValue('');
    expectPatches(fetch, { preferences: { [field]: ['芝麻'] } }, { preferences: { [field]: [] } });
    expect(overviewChips().getByText(group)).toHaveTextContent(`${group} 0`);
  });

  it('rejects blank, overlong, duplicate and 21st tags without calling PATCH', async () => {
    const tasteTags = ['清淡', ...Array.from({ length: 19 }, (_, i) => `标签${i}`)];
    const fetch = await openSettings({ ...defaultSettings, preferences: { tasteTags, avoidTags: [] } });
    const input = screen.getByRole('textbox', { name: '自定义口味' });
    for (const [value, message] of [
      ['   ', '标签不能为空'], ['长'.repeat(33), '最多 32 个字符'], [' 清淡 ', '这个标签已添加'], ['新标签', '每组最多 20 个标签'],
    ]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.click(button('添加口味'));
      expect(screen.getByRole('alert')).toHaveTextContent(message);
    }
    fireEvent.click(button('香辣'));
    expect(screen.getByRole('alert')).toHaveTextContent('每组最多 20 个标签');
    expectPatches(fetch);
  });

  it('PATCHes both preset and custom popup values including null', async () => {
    const fetch = await openSettings();
    for (const name of ['20 秒', '1 分钟', '3 分钟']) {
      fireEvent.click(button(name));
      await waitFor(() => expect(button(name)).toHaveAttribute('aria-pressed', 'true'));
    }
    fireEvent.change(customSeconds(), { target: { value: ' 125 ' } });
    fireEvent.click(button('保存秒数'));
    await waitFor(() => expect(customSeconds()).toHaveValue('125'));
    expect(within(screen.getByRole('region', { name: '推荐设置' })).getByText('125 秒')).toBeVisible();
    fireEvent.click(button('不自动'));
    await waitFor(() => expect(button('不自动')).toHaveAttribute('aria-pressed', 'true'));
    expectPatches(fetch,
      { settings: { autoPopupAfterSeconds: 20 } }, { settings: { autoPopupAfterSeconds: 60 } },
      { settings: { autoPopupAfterSeconds: 180 } }, { settings: { autoPopupAfterSeconds: 125 } },
      { settings: { autoPopupAfterSeconds: null } },
    );
  });

  it('rejects invalid custom timing and accepts both contract endpoints', async () => {
    const fetch = await openSettings();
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
    const fetch = await openSettings({ ...defaultSettings, settings: { ...defaultSettings.settings, candidateLimit: limit } });
    const lower = button('减少候选上限');
    const higher = button('增加候选上限');
    expect(screen.getByText('降低上限不会删除已有候选')).toBeVisible();
    expect(limit === 1 ? lower : higher).toBeDisabled();
    const next = limit === 1 ? 2 : 19;
    fireEvent.click(limit === 1 ? higher : lower);
    await waitFor(() => expect(currentLimit()).toHaveTextContent(String(next)));
    expectPatches(fetch, { settings: { candidateLimit: next } });
  });

  it('PATCHes the random switch and each consent as separate Boolean leaves', async () => {
    const fetch = await openSettings();
    const controls = ['显示随机挑选按钮', '历史记录用于推荐', '口味偏好与忌口用于推荐', '近期饮食／健康目标授权'];
    for (const name of controls) {
      const input = toggle(name);
      const previous = (input as HTMLInputElement).checked;
      fireEvent.click(input);
      await waitFor(() => expect((input as HTMLInputElement).checked).toBe(!previous));
    }
    fireEvent.click(toggle('历史记录用于推荐'));
    await waitFor(() => expect(toggle('历史记录用于推荐')).not.toBeChecked());
    expectPatches(fetch,
      { settings: { showRandom: false } }, { consents: { history: true } }, { consents: { taste: true } },
      { consents: { healthGoal: true } }, { consents: { history: false } },
    );
    expect(overviewChips().getByText('授权')).toHaveTextContent('授权 2/3');
  });

  it('keeps enabled controls locked during a write and then adopts the complete server response', async () => {
    const fetch = await openSettings();
    let finish!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('20 秒'));
    expect(button('不自动')).toHaveAttribute('aria-pressed', 'true');
    expect(button('3 分钟')).toBeDisabled();
    fireEvent.click(button('3 分钟'));
    fireEvent.click(button('增加候选上限'));
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 20 } });

    await act(async () => finish(Response.json({ data: {
      ...defaultSettings, settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 60, candidateLimit: 9 },
    } })));
    expect(button('1 分钟')).toHaveAttribute('aria-pressed', 'true');
    expect(button('3 分钟')).toBeEnabled();
    expect(currentLimit()).toHaveTextContent('9');
  });

  it('retains authoritative values and shows readable feedback when saving fails, then permits a retry', async () => {
    const fetch = await openSettings();
    fetch.mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    fireEvent.click(toggle('显示随机挑选按钮'));
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败。服务正忙');
    expect(toggle('显示随机挑选按钮')).toBeChecked();
    expect(screen.queryByText('已保存。')).not.toBeInTheDocument();

    fireEvent.click(toggle('显示随机挑选按钮'));
    await waitFor(() => expect(toggle('显示随机挑选按钮')).not.toBeChecked());
    expectPatches(fetch, { settings: { showRandom: false } }, { settings: { showRandom: false } });
  });

  it('reports save feedback through a floating toast outside the cards and the fieldset', async () => {
    await openSettings();
    fireEvent.click(button('20 秒'));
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

  it('shows the single disabled retention placeholder and exactly three consents without extra fields or tools', async () => {
    await openSettings();
    const retention = screen.getByRole('button', { name: '候选保留策略：规则暂未配置' });
    expect(retention).toBeDisabled();
    expect(retention).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    const consents = within(screen.getByRole('region', { name: '数据授权' }));
    expect(consents.getAllByRole('switch')).toHaveLength(3);
    expect(consents.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    expect(consents.getByText('关闭后不删除数据，仅停止用于推荐')).toBeVisible();
    expect(screen.queryByText(/优惠券|下单|支付|演示工具|重置演示|模拟进入/)).not.toBeInTheDocument();
  });

  it('asks for confirmation, then calls the bodyless DELETE once while pending and reports success only after 204', async () => {
    const fetch = await openSettings();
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
    const fetch = await openSettings();
    fireEvent.click(button('清空当前候选'));
    fireEvent.click(button('取消'));
    expect(screen.queryByText('确定清空当前候选？')).not.toBeInTheDocument();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(0);
  });

  it.each([
    [404, 'NOT_FOUND', '清空接口暂不可用'],
    [503, 'DATABASE_BUSY', '服务正忙'],
  ])('does not fake clearance when the API returns %d', async (status, code, message) => {
    const fetch = await openSettings();
    fireEvent.click(button('清空当前候选'));
    fetch.mockResolvedValueOnce(errorResponse(status, code, 'Contract error.'));
    fireEvent.click(button('确认清空'));
    expect(await screen.findByRole('alert')).toHaveTextContent(`清空失败。${message}`);
    expect(screen.queryByText('当前候选已清空。')).not.toBeInTheDocument();
    expect(button('确认清空')).toBeEnabled();
  });

  it('points out unauthorized tastes beside the tags and grants taste consent with one PATCH', async () => {
    const fetch = await openSettings({
      ...defaultSettings, preferences: { tasteTags: ['清淡'], avoidTags: [] },
    });
    const tastes = within(screen.getByRole('region', { name: '长期口味与忌口' }));
    expect(tastes.getByText('推荐暂不使用口味和忌口')).toBeVisible();

    fireEvent.click(tastes.getByRole('button', { name: '开启授权' }));
    await waitFor(() => expect(toggle('口味偏好与忌口用于推荐')).toBeChecked());
    expect(tastes.queryByText('推荐暂不使用口味和忌口')).not.toBeInTheDocument();
    expect(button('清淡')).toHaveAttribute('aria-pressed', 'true');
    expectPatches(fetch, { consents: { taste: true } });
  });

  it('hides the consent hint while taste consent is on and shows it again after turning it off', async () => {
    const fetch = await openSettings({ ...defaultSettings, consents: { ...defaultSettings.consents, taste: true } });
    expect(screen.queryByText('推荐暂不使用口味和忌口')).not.toBeInTheDocument();

    fireEvent.click(toggle('口味偏好与忌口用于推荐'));
    expect(await screen.findByText('推荐暂不使用口味和忌口')).toBeVisible();
    expectPatches(fetch, { consents: { taste: false } });
  });
});
