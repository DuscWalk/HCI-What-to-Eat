import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupDropOverlay, useDishGroupDrag, type DropTarget } from './DishGroupDropZone';
import type { DisplayDish as PreviewDish, DisplayShop as PreviewShop } from '../api/discovery';

const shop: PreviewShop = {
  id: 'shop-1',
  name: '测试面馆',
  category: '面食',
  image: '',
  rating: 4.8,
  negativeReviewRatePermille: 10,
  sales: 100,
  distance: 300,
  eta: 20,
  tags: [],
  dishes: [],
};

const dish: PreviewDish = {
  id: 'dish-1',
  name: '招牌牛肉面',
  price: 28,
  image: '',
  taste: '香辣',
  sales: 88,
};

function Harness({
  onDrop,
  groups = [{ id: 'g1', name: '分组1' }],
  canCreate = true,
  dishGroupIds = new Set<string>(),
}: {
  onDrop: (shop: PreviewShop, dish: PreviewDish, target: DropTarget) => void;
  groups?: { id: string; name: string }[];
  canCreate?: boolean;
  dishGroupIds?: ReadonlySet<string>;
}) {
  const drag = useDishGroupDrag({ enabled: true, onDrop });
  return (
    <>
      <article data-testid="dish-card" {...drag.bindDish(shop, dish)}>
        <span>{dish.name}</span>
        <div className="qty-stepper">
          <button type="button" className="qty-button">加</button>
        </div>
      </article>
      <GroupDropOverlay
        drag={drag.drag}
        hovered={drag.hovered}
        panelRef={drag.panelRef}
        groups={groups}
        currentGroupId={groups[0]?.id}
        counts={new Map(groups.map((g, i) => [g.id, i + 1]))}
        dishGroupIds={dishGroupIds}
        canCreate={canCreate}
      />
    </>
  );
}

function pointer(type: 'pointerdown' | 'pointermove' | 'pointerup', clientX: number, clientY: number) {
  return Object.assign(new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY }), { pointerId: 1, isPrimary: true });
}

describe('DishGroupDropZone', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ignores scrolling movement before the long-press threshold', () => {
    vi.useFakeTimers();
    const onDrop = vi.fn();
    render(<Harness onDrop={onDrop} />);
    const card = screen.getByTestId('dish-card');

    fireEvent(card, pointer('pointerdown', 100, 100));
    fireEvent(window, pointer('pointermove', 100, 130));
    act(() => { vi.advanceTimersByTime(350); });

    expect(screen.queryByRole('region', { name: '拖入分组投放区' })).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('opens the split drop zone on long-press and drops into NEW or an existing group', () => {
    vi.useFakeTimers();
    const onDrop = vi.fn();
    render(<Harness onDrop={onDrop} groups={[{ id: 'g1', name: '分组1' }, { id: 'g2', name: '分组2' }]} />);
    const card = screen.getByTestId('dish-card');

    fireEvent(card, pointer('pointerdown', 100, 100));
    act(() => { vi.advanceTimersByTime(280); });

    const overlay = screen.getByRole('region', { name: '拖入分组投放区' });
    expect(overlay).toBeVisible();
    const g2Zone = overlay.querySelector<HTMLElement>('[data-drop-group="g2"]')!;
    const newZone = overlay.querySelector<HTMLElement>('[data-drop-group="NEW"]')!;
    vi.spyOn(g2Zone, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 200, top: 200, bottom: 270, width: 200, height: 70, x: 0, y: 200, toJSON: () => ({}) });
    vi.spyOn(newZone, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 200, top: 280, bottom: 350, width: 200, height: 70, x: 0, y: 280, toJSON: () => ({}) });

    fireEvent(window, pointer('pointermove', 80, 230));
    expect(g2Zone).toHaveClass('is-over');
    fireEvent(window, pointer('pointermove', 80, 310));
    expect(newZone).toHaveClass('is-over');
    fireEvent(window, pointer('pointerup', 80, 310));

    expect(onDrop).toHaveBeenCalledWith(shop, dish, 'NEW');
    expect(screen.queryByRole('region', { name: '拖入分组投放区' })).toBeNull();
  });

  it('does not start drag when pressing the quantity stepper button', () => {
    vi.useFakeTimers();
    const onDrop = vi.fn();
    render(<Harness onDrop={onDrop} />);

    fireEvent(screen.getByRole('button', { name: '加' }), pointer('pointerdown', 50, 50));
    act(() => { vi.advanceTimersByTime(350); });

    expect(screen.queryByRole('region', { name: '拖入分组投放区' })).toBeNull();
  });
});
