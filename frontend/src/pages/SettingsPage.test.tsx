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
  await screen.findByRole('heading', { name: '推荐会参考' });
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
const tasteRow = (tag: string) => screen.getByRole('button', { name: new RegExp(`^${tag}，当前`) });
const levelPicker = (tag: string) => within(screen.getByRole('group', { name: `${tag}的档位` }));
const sourceDesc = (title: string) => region('推荐会参考').getByText((_, node) =>
  node?.matches('.setting-desc') === true && node.closest('.setting-row')?.textContent?.startsWith(title) === true);
const tasteSummary = () => sourceDesc('口味和忌口');

async function pickLevel(tag: string, level: string) {
  fireEvent.click(tasteRow(tag));
  fireEvent.click(levelPicker(tag).getByRole('button', { name: level }));
  await waitFor(() => expect(screen.queryByRole('group', { name: `${tag}的档位` })).not.toBeInTheDocument());
}
const toastOf = (text: string) => screen.getByText(text).closest('.toast');

describe('SettingsPage', () => {
  it('loads contract defaults from GET into the three cards, with more settings folded away', async () => {
    const fetch = mockSettings();
    render(<SettingsPage />);

    expect(screen.getByRole('status')).toHaveTextContent('正在加载设置');
    expect(await screen.findByRole('heading', { name: '推荐会参考' })).toBeVisible();
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/me/settings', { method: 'GET', credentials: 'include' }]]);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
      .toEqual(['推荐会参考', '口味和忌口', expect.stringMatching(/^更多设置/)]);
    expect(toggle('口味和忌口')).not.toBeChecked();
    expect(toggle('历史记录')).not.toBeChecked();
    expect(toggle('健康目标')).not.toBeChecked();
    expect(tasteSummary()).toHaveTextContent('已关闭，暂不参与推荐');
    expect(sourceDesc('历史记录')).toHaveTextContent('已关闭，暂不参与推荐');
    for (const tag of ['清淡', '香辣', '酸辣', '重口', '健康', '甜口']) {
      expect(tasteRow(tag)).toHaveAccessibleName(`${tag}，当前默认`);
      expect(tasteRow(tag)).toHaveAttribute('aria-expanded', 'false');
    }
    expect(button('添加忌口 香菜')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^移除忌口/ })).not.toBeInTheDocument();
    expect(screen.getByText('改动即时保存')).toBeVisible();

    expect(moreToggle()).toHaveAttribute('aria-expanded', 'false');
    expect(moreToggle()).toHaveTextContent('自动弹出 不自动 · 候选上限 5');
    expect(screen.queryByRole('switch', { name: '显示随机挑选按钮' })).not.toBeInTheDocument();
    fireEvent.click(moreToggle());
    expect(moreToggle()).toHaveAttribute('aria-expanded', 'true');
    expect(button('不自动')).toHaveAttribute('aria-pressed', 'true');
    expect(currentLimit()).toHaveTextContent('5');
    expect(toggle('显示随机挑选按钮')).toBeChecked();
    expect(customSeconds()).toHaveAccessibleDescription('10–3600 秒');
    expect(screen.queryByRole('group', { name: '每次推荐店数' })).not.toBeInTheDocument();
    fireEvent.click(moreToggle());
    expect(screen.queryByRole('switch', { name: '显示随机挑选按钮' })).not.toBeInTheDocument();
  });

  it('shows a load error and retries the real GET rather than applying client defaults', async () => {
    const fetch = mockSettings({
      ...withPrefs({ tasteTags: ['清淡'], lessTasteTags: ['香辣'], avoidTags: ['奶制品'] }),
      settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 73 },
    }).mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    render(<SettingsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('加载设置失败');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(button('重试加载'));
    expect(await screen.findByRole('button', { name: '移除忌口 奶制品' })).toBeVisible();
    expect(tasteRow('清淡')).toHaveAccessibleName('清淡，当前多来点');
    expect(tasteRow('香辣')).toHaveAccessibleName('香辣，当前少来点');
    expect(moreToggle()).toHaveTextContent('自动弹出 73 秒');
    fireEvent.click(moreToggle());
    expect(customSeconds()).toHaveValue('73');
    expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  });

  it('moves a taste between the three levels, sending only the lists that changed', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    expect(tasteSummary()).toHaveTextContent('还没设置口味和忌口');

    fireEvent.click(tasteRow('清淡'));
    expect(tasteRow('清淡')).toHaveAttribute('aria-expanded', 'true');
    expect(levelPicker('清淡').getByRole('button', { name: '默认' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(tasteRow('香辣'));
    expect(screen.queryByRole('group', { name: '清淡的档位' })).not.toBeInTheDocument();
    fireEvent.click(tasteRow('香辣'));
    expect(screen.queryByRole('group', { name: '香辣的档位' })).not.toBeInTheDocument();
    expectPatches(fetch);

    await pickLevel('清淡', '多来点');
    expect(tasteRow('清淡')).toHaveAccessibleName('清淡，当前多来点');
    await waitFor(() => expect(tasteRow('清淡')).toHaveFocus());
    await pickLevel('清淡', '少来点');
    await pickLevel('香辣', '少来点');
    await pickLevel('健康', '多来点');
    expect(tasteSummary()).toHaveTextContent('多来点 健康 · 少来点 清淡、香辣');
    await pickLevel('清淡', '默认');
    expect(tasteRow('清淡')).toHaveAccessibleName('清淡，当前默认');
    expectPatches(fetch,
      { preferences: { tasteTags: ['清淡'] } },
      { preferences: { tasteTags: [], lessTasteTags: ['清淡'] } },
      { preferences: { lessTasteTags: ['清淡', '香辣'] } },
      { preferences: { tasteTags: ['健康'] } },
      { preferences: { lessTasteTags: ['香辣'] } },
    );
  });

  it('adds a trimmed custom taste as 多来点 and removes it through the level picker', async () => {
    const fetch = await openSettings();
    const input = screen.getByRole('textbox', { name: '添加口味' });
    fireEvent.change(input, { target: { value: '  芝麻酱  ' } });
    fireEvent.click(button('添加口味'));
    expect(await screen.findByRole('button', { name: '芝麻酱，当前多来点' })).toBeVisible();
    expect(input).toHaveValue('');

    fireEvent.click(tasteRow('芝麻酱'));
    expect(levelPicker('芝麻酱').queryByRole('button', { name: '默认' })).not.toBeInTheDocument();
    fireEvent.click(levelPicker('芝麻酱').getByRole('button', { name: '少来点' }));
    await waitFor(() => expect(tasteRow('芝麻酱')).toHaveAccessibleName('芝麻酱，当前少来点'));
    await pickLevel('芝麻酱', '移除');
    expect(screen.queryByRole('button', { name: /^芝麻酱，/ })).not.toBeInTheDocument();
    expectPatches(fetch,
      { preferences: { tasteTags: ['芝麻酱'] } },
      { preferences: { tasteTags: [], lessTasteTags: ['芝麻酱'] } },
      { preferences: { lessTasteTags: [] } },
    );
  });

  it('rejects blank, overlong, listed and 21st tastes, and a full level, without calling PATCH', async () => {
    const tasteTags = ['清淡', ...Array.from({ length: 19 }, (_, i) => `口味${i}`)];
    const fetch = await openSettings(withPrefs({ tasteTags }));
    const input = screen.getByRole('textbox', { name: '添加口味' });
    for (const [value, message] of [
      ['   ', '请输入内容'], ['长'.repeat(33), '最多 32 个字符'], [' 香辣 ', '已经在列表里'], ['新口味', '最多 20 个多来点的口味'],
    ]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.click(button('添加口味'));
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
    }
    fireEvent.click(tasteRow('香辣'));
    fireEvent.click(levelPicker('香辣').getByRole('button', { name: '多来点' }));
    expect(await screen.findByText('每一档最多 20 个口味，请先调回默认几个。')).toBeVisible();
    expectPatches(fetch);
  });

  it('adds avoided ingredients from suggestions or typing, and removes them with an exact array', async () => {
    const fetch = await openSettings();
    fireEvent.click(button('添加忌口 香菜'));
    expect(await screen.findByRole('button', { name: '移除忌口 香菜' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '添加忌口 香菜' })).not.toBeInTheDocument();

    const input = screen.getByRole('textbox', { name: '添加忌口' });
    fireEvent.change(input, { target: { value: '  芝麻 ' } });
    fireEvent.click(button('添加忌口'));
    expect(await screen.findByRole('button', { name: '移除忌口 芝麻' })).toBeVisible();
    expect(input).toHaveValue('');
    fireEvent.change(input, { target: { value: '香菜' } });
    fireEvent.click(button('添加忌口'));
    expect(screen.getByRole('alert')).toHaveTextContent('已经在列表里');

    fireEvent.click(button('移除忌口 香菜'));
    await waitFor(() => expect(button('添加忌口 香菜')).toBeVisible());
    expectPatches(fetch,
      { preferences: { avoidTags: ['香菜'] } },
      { preferences: { avoidTags: ['香菜', '芝麻'] } },
      { preferences: { avoidTags: ['芝麻'] } },
    );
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
    const history = sourceDesc('历史记录');
    expect(history).toHaveTextContent('已关闭，暂不参与推荐');
    for (const name of ['显示随机挑选按钮', '历史记录', '口味和忌口', '健康目标']) {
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
    expect(tasteRow('清淡')).toBeDisabled();
    fireEvent.click(button('3 分钟'));
    fireEvent.click(button('增加候选上限'));
    expectPatches(fetch, { settings: { autoPopupAfterSeconds: 20 } });

    await act(async () => finish(Response.json({ data: {
      ...withPrefs({ lessTasteTags: ['清淡'] }),
      settings: { ...defaultSettings.settings, autoPopupAfterSeconds: 60, candidateLimit: 9 },
    } })));
    expect(button('1 分钟')).toHaveAttribute('aria-pressed', 'true');
    expect(button('3 分钟')).toBeEnabled();
    expect(currentLimit()).toHaveTextContent('9');
    expect(tasteRow('清淡')).toHaveAccessibleName('清淡，当前少来点');
  });

  it('retains authoritative values and shows readable feedback when saving fails, then permits a retry', async () => {
    const fetch = await openSettings();
    fetch.mockResolvedValueOnce(errorResponse(503, 'DATABASE_BUSY', 'Busy.'));
    fireEvent.click(tasteRow('甜口'));
    fireEvent.click(levelPicker('甜口').getByRole('button', { name: '少来点' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败。服务正忙');
    expect(tasteRow('甜口')).toHaveAccessibleName('甜口，当前默认');
    expect(screen.queryByText('已保存。')).not.toBeInTheDocument();

    fireEvent.click(levelPicker('甜口').getByRole('button', { name: '少来点' }));
    await waitFor(() => expect(tasteRow('甜口')).toHaveAccessibleName('甜口，当前少来点'));
    expectPatches(fetch, { preferences: { lessTasteTags: ['甜口'] } }, { preferences: { lessTasteTags: ['甜口'] } });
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
    const sources = region('推荐会参考');
    expect(sources.getAllByRole('switch')).toHaveLength(3);
    expect(sources.queryByRole('textbox')).not.toBeInTheDocument();
    expect(sources.getByText('暂未用于推荐')).toBeVisible();
    expect(sources.getByText('关闭后不删除数据，仅停止用于推荐')).toBeVisible();
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '去记录页修正' })).not.toBeInTheDocument();

    fireEvent.click(moreToggle());
    const retention = screen.getByRole('button', { name: '候选保留策略：规则暂未配置' });
    expect(retention).toBeDisabled();
    expect(retention).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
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

  it('points out unauthorized tastes beside the tags and grants taste consent with one PATCH', async () => {
    const fetch = await openSettings(withPrefs({ tasteTags: ['清淡'], avoidTags: ['香菜'] }));
    const tastes = region('口味和忌口');
    expect(tastes.getByText('推荐暂不使用口味和忌口')).toBeVisible();

    fireEvent.click(tastes.getByRole('button', { name: '开启授权' }));
    await waitFor(() => expect(toggle('口味和忌口')).toBeChecked());
    expect(tastes.queryByText('推荐暂不使用口味和忌口')).not.toBeInTheDocument();
    expect(tasteSummary()).toHaveTextContent('多来点 清淡 · 不吃 香菜');
    expectPatches(fetch, { consents: { taste: true } });
  });

  it('hides the consent hint while taste consent is on and shows it again after turning it off', async () => {
    const fetch = await openSettings(withPrefs({}, { taste: true }));
    expect(screen.queryByText('推荐暂不使用口味和忌口')).not.toBeInTheDocument();

    fireEvent.click(toggle('口味和忌口'));
    expect(await screen.findByText('推荐暂不使用口味和忌口')).toBeVisible();
    expect(tasteSummary()).toHaveTextContent('已关闭');
    expectPatches(fetch, { consents: { taste: false } });
  });
});
