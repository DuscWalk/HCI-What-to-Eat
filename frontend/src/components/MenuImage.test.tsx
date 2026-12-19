import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MenuImage } from './MenuImage';

it('uses a versioned thumbnail for cards and retries the original before the fallback', () => {
  const original = '/img/l/d/meal.webp?v=abc';
  const { container } = render(<MenuImage wide priority src={original} alt="例餐" />);
  const image = () => screen.getByRole('img');
  expect(image()).toHaveAttribute('src', '/img/d/meal.webp?v=abc');
  expect(image()).toHaveAttribute('loading', 'eager');
  expect(container.querySelector('source')).toHaveAttribute('srcset', original);
  fireEvent.error(image());
  expect(image()).toHaveAttribute('src', original);
  expect(container.querySelector('source')).toBeNull();
  fireEvent.error(image());
  expect(image()).toHaveAttribute('src', '/food/fallback.svg');
});

it('does not rewrite remote URLs and leaves record placeholders visible after a failure', () => {
  const src = 'https://example.test/img/l/s/shop.webp';
  const { rerender } = render(<MenuImage src={src} alt="商家" hideOnError />);
  expect(screen.getByRole('img')).toHaveAttribute('src', src);
  fireEvent.error(screen.getByRole('img'));
  expect(screen.queryByRole('img')).toBeNull();
  rerender(<MenuImage src="/img/l/s/other.webp" alt="另一家店" />);
  expect(screen.getByRole('img')).toHaveAttribute('src', '/img/s/other.webp');
  expect(screen.getByRole('img')).toHaveAttribute('loading', 'lazy');
});
