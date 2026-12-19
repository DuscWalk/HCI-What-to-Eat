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

it('shows a single short custom preference inline and long choices in a native picker', () => {
  const onChange = vi.fn();
  const { rerender } = render(<TasteFilter value="不限" extra={['海鲜']} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: '海鲜' }));
  expect(onChange).toHaveBeenCalledWith('海鲜');
  const long = '黑松露奶油意大利面';
  rerender(<TasteFilter value={long} extra={[long]} onChange={onChange} />);
  expect(screen.getByRole('combobox')).toHaveValue(long);
  fireEvent.click(screen.getByRole('button', { name: '不限' }));
  expect(onChange).toHaveBeenLastCalledWith('不限');
});
