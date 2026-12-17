import { useRef, type HTMLAttributes, type PointerEvent, type RefObject } from 'react';

/** 从抽屉任意位置或右侧露出的窄条左划。与候选行的拖动删除分开，后者仍需完整拖动。 */
export function useDrawerDismiss(drawer: RefObject<HTMLElement>, open: boolean, close: () => void): HTMLAttributes<HTMLDivElement> {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);

  function move(event: PointerEvent<HTMLDivElement>) {
    const from = start.current;
    if (!open || !from || from.id !== event.pointerId) return;
    const left = from.x - event.clientX;
    const vertical = Math.abs(event.clientY - from.y);
    // 只锁定意图明确的纵向滚动；允许手指起步略偏以及接近 60° 的斜划。
    if (vertical >= 14 && Math.abs(left) < vertical * .5) {
      start.current = null;
      return;
    }
    // 在浏览器把斜划判为纵向滚动并取消指针之前识别，不要求速度或松手。
    if (left < 8 || left < vertical * .6) return;
    start.current = null;
    suppressClick.current = true;
    close();
  }

  return {
    onPointerDownCapture(event) {
      if (event.isPrimary === false || event.button !== 0) return;
      suppressClick.current = false;
      start.current = null;
      const panel = drawer.current;
      if (!open || !panel) return;
      // 不接管底部导航，也不接管桌面上距离抽屉很远的首页操作。
      if (!panel.contains(event.target as Node) &&
          (event.clientY > panel.offsetHeight || event.clientX > panel.offsetWidth + 80)) return;
      start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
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
    // 收起时手指可能还在按钮或菜品上，避免松手点击穿透到首页。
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
