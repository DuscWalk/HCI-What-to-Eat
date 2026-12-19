import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { defaultSettings } from '../test/settingsFixture';
import { personalChoices, TasteFilter } from './TasteFilter';

it('gates learned and manually saved options separately without duplicating presets', () => {
  const choices = (taste: boolean, history: boolean) => personalChoices({ ...defaultSettings,
    preferences: { tasteWeights: { 清淡: 85, 芝士: 100, 海鲜: 50, 不限: 2 } },
    consents: { history, taste, healthGoal: false },
    derived: { historyRecordCount: 3, historyDeltas: {}, effectiveWeights: {}, suggestions: ['海鲜', '松露'] } });
  expect(choices(false, false)).toEqual([]);
  expect(choices(true, false)).toEqual(['芝士', '海鲜']);
  expect(choices(false, true)).toEqual(['海鲜', '松露']);
  expect(choices(true, true)).toEqual(['芝士', '海鲜', '松露']);
});

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const input = () => screen.getByRole('textbox', { name: '自定义饮食偏好' });
const enter = (value: string) => fireEvent.change(input(), { target: { value } });
function setup(value: string[] = [], extra: string[] = []) {
  const onChange = vi.fn();
  const onError = vi.fn();
  const onPreview = vi.fn();
  render(<TasteFilter value={value} extra={extra} onChange={onChange} onPreview={onPreview} onError={onError} />);
  return { onChange, onPreview, onError };
}

it.each([[], ['海鲜'], ['海鲜', '黑松露奶油意大利面']].map(extra => ({ extra })))('keeps the same controls with $extra and makes shortcuts optional', ({ extra }) => {
  const { onChange } = setup([], extra);
  expect(screen.getByRole('group', { name: '偏好' })).toBeVisible();
  expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['不限', '家常', '清淡', '香辣', '酸辣', '甜口', '自定义']);
  click('自定义');
  expect(button('确定')).toBeDisabled();
  if (extra.length) {
    expect(input()).not.toHaveFocus();
    const tag = extra[extra.length - 1];
    click(tag);
    expect(button(tag)).toHaveAttribute('aria-pressed', 'true');
    expect(onChange).not.toHaveBeenCalled();
    click('确定');
    expect(onChange).toHaveBeenCalledWith([tag]);
  } else {
    expect(input()).toHaveFocus();
    enter('  芝士  ');
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(['芝士']);
  }
  expect(button('自定义')).toBeVisible();
});

it('keeps presets and toggles multiple saved and typed filters in one request', () => {
  const { onChange } = setup(['家常', '牛肉'], ['芝士', '海鲜', '麻辣']);
  click('自定义');
  expect(button('牛肉')).toHaveAttribute('aria-pressed', 'true');
  click('牛肉');
  click('芝士');
  click('海鲜');
  click('麻辣');
  click('麻辣');
  expect(button('麻辣')).toHaveAttribute('aria-pressed', 'false');
  expect(button('芝士')).toHaveAttribute('aria-pressed', 'true');
  expect(button('海鲜')).toHaveAttribute('aria-pressed', 'true');
  enter(' 芝士、番茄，鸡蛋, 家常 ');
  expect(onChange).not.toHaveBeenCalled();
  click('确定');
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith(['家常', '芝士', '海鲜', '番茄', '鸡蛋']);
});

it('discards edits only on escape or cancel without dropping active filters', () => {
  const { onChange } = setup(['牛肉'], ['海鲜']);
  for (const method of ['escape', 'cancel']) {
    click('自定义');
    expect(input()).toHaveValue('');
    expect(button('牛肉')).toHaveAttribute('aria-pressed', 'true');
    expect(button('海鲜')).toHaveAttribute('aria-pressed', 'false');
    click('牛肉');
    click('海鲜');
    enter('鸡肉');
    if (method === 'escape') fireEvent.keyDown(input(), { key: 'Escape' });
    if (method === 'cancel') click('取消');
    expect(screen.queryByRole('textbox')).toBeNull();
  }
  expect(onChange).not.toHaveBeenCalled();
});

it('respects the server limits including presets, allowing the user to correct a draft', () => {
  const { onChange, onError } = setup(['清淡']);
  click('自定义');
  enter('菜'.repeat(33));
  click('确定');
  expect(onError).toHaveBeenCalledWith('每项偏好最多 32 个字');
  enter(Array.from({ length: 20 }, (_, i) => `菜${i}`).join('、'));
  click('确定');
  expect(onError).toHaveBeenCalledWith('最多可选择 20 项偏好');
  expect(onChange).not.toHaveBeenCalled();
  enter('虾');
  click('确定');
  expect(onChange).toHaveBeenCalledWith(['清淡', '虾']);
});

it('keeps typed text and respects updated choices when settings arrive mid-edit', () => {
  const onChange = vi.fn();
  const view = (value: string[], extra: string[]) => <TasteFilter value={value} extra={extra} onChange={onChange} onPreview={vi.fn()} onError={vi.fn()} />;
  const { rerender } = render(view(['家常'], []));
  click('自定义');
  enter('柠檬');
  rerender(view(['家常', '芝士'], ['芝士', '海鲜']));
  expect(input()).toHaveValue('柠檬');
  expect(button('芝士')).toHaveAttribute('aria-pressed', 'true');
  click('海鲜');
  click('确定');
  expect(onChange).toHaveBeenCalledWith(['家常', '芝士', '海鲜', '柠檬']);
});

it('previews complete selections, ignoring composition, replaced text and invalid entries', () => {
  vi.useFakeTimers();
  try {
    const { onPreview, onChange } = setup([], ['芝士', '海鲜']);
    const pause = () => act(() => { vi.advanceTimersByTime(350); });
    click('自定义');
    onPreview.mockClear();
    click('芝士');
    click('海鲜');
    pause();
    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onPreview).toHaveBeenLastCalledWith(['芝士', '海鲜']);
    fireEvent.compositionStart(input());
    enter('niurou');
    pause();
    expect(onPreview).toHaveBeenCalledTimes(1);
    enter('牛肉');
    fireEvent.compositionEnd(input());
    pause();
    expect(onPreview).toHaveBeenLastCalledWith(['芝士', '海鲜', '牛肉']);
    enter('鸡');
    enter('鸡蛋');
    pause();
    expect(onPreview).toHaveBeenCalledTimes(3);
    expect(onPreview).toHaveBeenLastCalledWith(['芝士', '海鲜', '鸡蛋']);
    enter('鸡'.repeat(33));
    pause();
    expect(onPreview).toHaveBeenLastCalledWith(null);
    click('取消');
    expect(onPreview).toHaveBeenLastCalledWith(null);
    expect(onChange).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it('keeps all selections when dismissing the keyboard with a tap outside', () => {
  const { onChange } = setup([], ['芝士', '海鲜']);
  click('自定义');
  click('芝士');
  click('海鲜');
  enter('牛肉');
  fireEvent.pointerDown(document.body);
  expect(onChange).toHaveBeenCalledWith(['芝士', '海鲜', '牛肉']);
  expect(screen.queryByRole('textbox')).toBeNull();
});
