import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import '../test/pointerEvent';
import { SwipeToDelete } from './SwipeToDelete';

// 以每 100ms 一个采样的正常速度拖动。
function drag(element: Element, dx: number, dy = 0) {
  const at = (step: number) => ({ pointerId: 1, pointerType: 'touch', button: 0, clientX: 200 + dx * step / 2, clientY: 100 + dy * step / 2, timeStamp: 1000 + step * 100 });
  fireEvent.pointerDown(element, at(0));
  fireEvent.pointerMove(element, at(1));
  fireEvent.pointerMove(element, at(2));
  fireEvent.pointerUp(element, at(2));
}

function setup() {
  const onDelete = vi.fn();
  const onOpen = vi.fn();
  render(<SwipeToDelete label="移除鸡腿饭" onDelete={onDelete}><button type="button" onClick={onOpen}>鸡腿饭</button></SwipeToDelete>);
  const content = screen.getByRole('button', { name: '鸡腿饭' }).parentElement!;
  const row = content.parentElement!;
  return { onDelete, onOpen, content, row };
}

it('reveals the red delete button after a left swipe and deletes only when it is pressed', () => {
  const { onDelete, content, row } = setup();
  expect(row).not.toHaveClass('is-open');
  drag(content, -120);
  expect(row).toHaveClass('is-open');
  expect(content).toHaveStyle({ transform: 'translateX(-80px)' });
  expect(onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '移除鸡腿饭' }));
  expect(onDelete).toHaveBeenCalledTimes(1);
});

it('leaves vertical scrolling and short drags alone', () => {
  const { content, row } = setup();
  drag(content, -20, 160);
  expect(row).not.toHaveClass('is-open');
  drag(content, -30);
  expect(row).not.toHaveClass('is-open');
});

it('closes on a tap of the content without triggering it, and opens when the delete button gets keyboard focus', async () => {
  const { onOpen, content, row } = setup();
  drag(content, -120);
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.click(screen.getByRole('button', { name: '鸡腿饭' }));
  expect(onOpen).not.toHaveBeenCalled();
  expect(row).not.toHaveClass('is-open');
  fireEvent.focus(screen.getByRole('button', { name: '移除鸡腿饭' }));
  expect(row).toHaveClass('is-open');
  drag(content, 120);
  expect(row).not.toHaveClass('is-open');
});
