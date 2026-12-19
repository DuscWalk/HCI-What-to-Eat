import { fireEvent, render, screen } from '@testing-library/react';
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

it.each([[], ['海鲜'], ['海鲜', '黑松露奶油意大利面']].map(extra => ({ extra })))('keeps the same controls with $extra and makes shortcuts optional', ({ extra }) => {
  const onChange = vi.fn();
  render(<TasteFilter value="不限" extra={extra} onChange={onChange} />);
  expect(screen.getByRole('group', { name: '偏好' })).toBeVisible();
  const buttons = screen.getAllByRole('button');
  expect(buttons.map(b => b.textContent)).toEqual(['不限', '家常', '清淡', '香辣', '酸辣', '甜口', '自定义']);
  fireEvent.click(buttons[6]);
  const input = screen.getByRole('textbox', { name: '自定义饮食偏好' });
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute('maxlength', '32');
  expect(screen.getByRole('button', { name: '确定' })).toBeDisabled();
  if (extra.length) {
    const tag = extra[extra.length - 1];
    fireEvent.click(screen.getByRole('button', { name: tag }));
    expect(onChange).toHaveBeenCalledWith(tag);
  } else {
    fireEvent.change(input, { target: { value: '  芝士  ' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('芝士');
  }
  expect(screen.getByRole('button', { name: '自定义' })).toBeVisible();
});

it('discards a draft on escape, cancel or outside tap and preserves the active filter', () => {
  const onChange = vi.fn();
  render(<TasteFilter value="牛肉" extra={[]} onChange={onChange} />);
  for (const method of ['escape', 'cancel', 'outside']) {
    fireEvent.click(screen.getByRole('button', { name: '自定义', pressed: true }));
    const input = screen.getByRole('textbox');
    expect(input).toHaveValue('牛肉');
    fireEvent.change(input, { target: { value: '鸡肉' } });
    if (method === 'escape') fireEvent.keyDown(input, { key: 'Escape' });
    if (method === 'cancel') fireEvent.click(screen.getByRole('button', { name: '取消' }));
    if (method === 'outside') fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('textbox')).toBeNull();
  }
  expect(onChange).not.toHaveBeenCalled();
});
