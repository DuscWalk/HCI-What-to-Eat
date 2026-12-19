import { useRef, type HTMLAttributes, type PointerEvent, type RefObject } from 'react';

type Gesture = { id: number; x: number; y: number } & (
  | { kind: 'help' }
  | { kind: 'open'; button: HTMLButtonElement }
  | { kind: 'close' }
);

/** 同一次触摸只交给一个面板，尤其是抽屉里的袋子：左划收抽屉，左下划打开分组。 */
export function usePanelGestures({ drawer, helpOpen, closeHelp, cartOpen, openCart, closeCart }: {
  drawer: RefObject<HTMLElement>; helpOpen: boolean; closeHelp: () => void;
  cartOpen: boolean; openCart: (button: HTMLButtonElement) => void; closeCart: () => void;
}): HTMLAttributes<HTMLDivElement> {
  const start = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);

  function move(event: PointerEvent<HTMLDivElement>) {
    const from = start.current;
    if (!from || from.id !== event.pointerId) return;
    const dx = event.clientX - from.x, dy = event.clientY - from.y;
    if (from.kind === 'help') {
      // 锁定纵向滚动；允许朝左接近 60° 的斜划。
      if (Math.abs(dy) >= 14 && Math.abs(dx) < Math.abs(dy) * .5) start.current = null;
      if (!helpOpen || -dx < 8 || -dx < Math.abs(dy) * .6) return;
      closeHelp();
    } else if (from.kind === 'open') {
      if (cartOpen) return;
      // 反向拖动不是轻点，避免抬手后触发按钮的默认点击。
      if (Math.hypot(dx, dy) >= 8) suppressClick.current = true;
      if (dy >= 7 && dx <= dy * .6 && -dx <= dy * 2.5) openCart(from.button);
      else if (helpOpen && -dx >= 10 && dy < -dx * .4) closeHelp();
      else return;
    } else {
      // 候选行向左拖动仍是删除，分组标签的横向滑动也不收起。
      if (Math.abs(dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 2) start.current = null;
      if (!cartOpen || -dy < 7 || -dx > -dy * .6 || dx > -dy * 2) return;
      closeCart();
    }
    start.current = null;
    suppressClick.current = true;
  }

  return {
    onPointerDownCapture(event) {
      if (event.isPrimary === false || event.button !== 0) return;
      suppressClick.current = false;
      start.current = null;
      if (!(event.target instanceof Element) || event.target.closest('input, textarea, select, .taste-filter, .taste-applied-list')) return;
      const point = { id: event.pointerId, x: event.clientX, y: event.clientY };
      const button = event.target.closest<HTMLButtonElement>('button[aria-controls="candidate-panel"]');
      if (button) {
        button.setPointerCapture?.(event.pointerId);
        start.current = cartOpen ? { ...point, kind: 'close' } : { ...point, kind: 'open', button };
      } else if (cartOpen && event.target.closest('#candidate-panel')) {
        // 还有菜没看到时上划优先滚列表；到底后下一次上划再收起。
        const list = event.target.closest('.candidate-scroll');
        if (list && list.scrollTop + list.clientHeight < list.scrollHeight - 1) return;
        start.current = { ...point, kind: 'close' };
      } else if (helpOpen && drawer.current) {
        const panel = drawer.current;
        if (!panel.contains(event.target) && (point.y > panel.offsetHeight || point.x > panel.offsetWidth + 80)) return;
        start.current = { ...point, kind: 'help' };
      }
    },
    onPointerMoveCapture: move,
    onPointerUpCapture(event) {
      if (start.current?.id !== event.pointerId) return;
      move(event); // 快划可能只有按下和抬起两次采样。
      start.current = null;
    },
    onPointerCancelCapture(event) {
      if (start.current?.id === event.pointerId) start.current = null;
    },
    // 面板在抬手前已经切换，不再把这次手势合成为对入口或下层按钮的点击。
    onTouchEndCapture(event) {
      if (suppressClick.current && event.cancelable) event.preventDefault();
    },
    onClickCapture(event) {
      if (!suppressClick.current || event.detail === 0) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
