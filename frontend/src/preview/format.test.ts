import { expect, test } from 'vitest';
import { money } from './format';

test('money uses the same precision for comparisons and distinguishes unknown from zero', () => {
  expect(money(24)).toBe('24.00');
  expect(money(19.9)).toBe('19.90');
  expect(money(0)).toBe('0.00');
  expect(money(null)).toBe('金额未知');
});
